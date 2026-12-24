import type { BuildVariant, ChampionId, RuneSelection, Settings, SpellId } from '../../domain/types';
import type { ImportStatusView } from '../../../shared/contract';
import type { ImportRequest, ImportResult, ImportService } from '../actions/import-service';
import { importStatus, recordImport, type LastImport } from '../actions/import-status';
import { recommendedVariant } from '../../domain/builds';

type Half = 'runes' | 'spells';

export interface BuildSessionDeps {
  importer: Pick<ImportService, 'import' | 'importOnLockIn' | 'endLock'>;
  onChange: () => void;
}

/** The most played spell pair of a variant; null when the source gives none. */
export function mostPlayedSpells(variant: BuildVariant): [SpellId, SpellId] | null {
  return [...variant.spells].sort((a, b) => b.games - a.games)[0]?.spells ?? null;
}

/**
 * The builds of one champ select (D-052, D-089): the variant shown for each champion, the user's rune edits
 * and what was imported. Everything lives in memory and is gone with the champ select.
 */
export class BuildSession {
  private readonly selected = new Map<ChampionId, string>();
  private readonly edits = new Map<string, RuneSelection>();
  private last: LastImport | null = null;
  private running: Record<Half, number> = { runes: 0, spells: 0 };
  private failed: { championId: ChampionId; what: Half | 'both' } | null = null;
  /** Grows on reset, so an import that ends after its champ select changes nothing here. */
  private epoch = 0;

  constructor(private readonly deps: BuildSessionDeps) {}

  reset(): void {
    this.epoch++;
    this.selected.clear();
    this.edits.clear();
    this.last = null;
    this.running = { runes: 0, spells: 0 };
    this.failed = null;
    this.deps.importer.endLock();
  }

  /** The variant chosen for the champion, or else the recommended one (D-090). */
  shownVariant(championId: ChampionId, variants: readonly BuildVariant[]): BuildVariant | null {
    const key = this.selected.get(championId);
    return variants.find((variant) => variant.key === key) ?? recommendedVariant(variants);
  }

  select(championId: ChampionId, variantKey: string): void {
    this.selected.set(championId, variantKey);
    this.failed = null;
  }

  edit(championId: ChampionId, variantKey: string, runes: RuneSelection): void {
    this.edits.set(editKey(championId, variantKey), runes);
    this.failed = null;
  }

  resetEdit(championId: ChampionId, variantKey: string): void {
    this.edits.delete(editKey(championId, variantKey));
  }

  editOf(championId: ChampionId, variantKey: string): RuneSelection | null {
    return this.edits.get(editKey(championId, variantKey)) ?? null;
  }

  /** The buttons always import, whatever was imported before (D-095). */
  async importRunes(championName: string, variant: BuildVariant): Promise<void> {
    await this.track(variant.championId, ['runes'], () =>
      this.deps.importer.import(this.runesRequest(championName, variant)),
    );
  }

  async importSpells(
    ref: { championId: ChampionId; variantKey: string },
    pair: [SpellId, SpellId],
    flashKey: Settings['build']['flashKey'],
  ): Promise<void> {
    await this.track(ref.championId, ['spells'], () =>
      this.deps.importer.import({ spells: { ...ref, pair, flashKey } }),
    );
  }

  /** *Import on lock in*: once per locked champion; the import service remembers which one (D-095). */
  async importOnLockIn(championName: string, variant: BuildVariant, settings: Settings): Promise<void> {
    const enabled = settings.experimental.importOnLockIn;
    const pair = mostPlayedSpells(variant);
    const { championId, key: variantKey } = variant;
    const request = {
      ...this.runesRequest(championName, variant),
      ...(pair && { spells: { championId, variantKey, pair, flashKey: settings.build.flashKey } }),
    };
    const run = () => this.deps.importer.importOnLockIn(enabled, request);
    if (enabled) await this.track(championId, pair ? ['runes', 'spells'] : ['runes'], run);
    else await run();
  }

  /** The status line for a variant as it is shown now. */
  status(championId: ChampionId, variantKey: string, runes: RuneSelection): ImportStatusView {
    const { runes: runesRunning, spells: spellsRunning } = this.running;
    if (runesRunning + spellsRunning > 0) {
      const what = runesRunning === 0 ? 'spells' : spellsRunning === 0 ? 'runes' : 'both';
      return { state: 'importing', what, pageName: null };
    }
    if (this.failed?.championId === championId) {
      return { state: 'failed', what: this.failed.what, pageName: null };
    }
    const { state, what, pageName } = importStatus(this.last, { championId, variantKey, runes });
    return { state: state === 'notImported' ? 'idle' : state, what, pageName };
  }

  /** The variant the runes in the client come from (or the spells, without runes). */
  importedVariant(championId: ChampionId): string | null {
    if (this.last?.championId !== championId) return null;
    return (this.last.runes ?? this.last.spells)?.variantKey ?? null;
  }

  private runesRequest(
    championName: string,
    variant: BuildVariant,
  ): ImportRequest & Required<Pick<ImportRequest, 'runes'>> {
    const { championId, key: variantKey } = variant;
    const runes = this.editOf(championId, variantKey);
    return { runes: { championName, variant, edit: runes && { championId, variantKey, runes } } };
  }

  private async track(
    championId: ChampionId,
    halves: Half[],
    run: () => Promise<ImportResult | null>,
  ): Promise<void> {
    const epoch = this.epoch;
    // Runes and spells asked one right after the other are one import: a failure of the first one stays.
    if (this.running.runes + this.running.spells === 0) this.failed = null;
    for (const half of halves) this.running[half]++;
    this.deps.onChange();
    const result = await run().catch((): ImportResult => {
      const error = { ok: false, error: 'clientError' } as const;
      return {
        runes: halves.includes('runes') ? error : null,
        spells: halves.includes('spells') ? error : null,
      };
    });
    if (epoch !== this.epoch) return;
    for (const half of halves) this.running[half]--;
    if (result) {
      this.last = recordImport(this.last, result);
      for (const half of halves) if (result[half]?.ok === false) this.fail(championId, half);
    }
    this.deps.onChange();
  }

  private fail(championId: ChampionId, half: Half): void {
    const other = this.failed?.championId === championId && this.failed.what !== half;
    this.failed = { championId, what: other ? 'both' : half };
  }
}

const editKey = (championId: ChampionId, variantKey: string): string => `${championId}|${variantKey}`;
