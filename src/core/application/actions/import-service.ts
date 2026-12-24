/**
 * Import use cases (D-027, D-052): writes the chosen rune page and summoner spells to the League client.
 * Only `RunePagesPort` and `SummonerSpellsPort` are used (D-050). Nothing is stored: the edits and the
 * chosen spell pair come in with each call (D-084, D-089). Errors are returned as codes, never thrown.
 */
import { assembleRunePage, isPickwisePage, isWellFormedRunePage, runePageName } from '../../domain/runes';
import type {
  BuildVariant,
  ChampionId,
  RuneEdit,
  RunePage,
  RunePageInfo,
  RuneSelection,
  Settings,
  SpellId,
} from '../../domain/types';
import type { Logger, RunePagesPort, SummonerSpellsPort } from '../ports';

const SCOPE = 'import';

/** Data Dragon's and the client's ID for Flash. */
export const FLASH_SPELL_ID = 4;

/** The page that is overwritten when there is no Pickwise page and no room for one (D-027). */
const FALLBACK_PAGE_INDEX = 2;

export type ImportErrorCode =
  /** The page is not well formed, so it was not sent. */
  | 'invalidPage'
  /** No Pickwise page, no room, and the third page is missing or cannot be edited. */
  | 'noPageAvailable'
  /** The pair is not two different spells. */
  | 'invalidSpells'
  /** The League client rejected a call or did not answer. */
  | 'clientError';

export interface RunesRequest {
  championName: string;
  variant: BuildVariant;
  /** The user's edits for this champ select, if any (D-089). */
  edit: RuneEdit | null;
}

export interface SpellsRequest {
  championId: ChampionId;
  variantKey: string;
  pair: [SpellId, SpellId];
  flashKey: Settings['build']['flashKey'];
}

/** Runes, spells or both. */
export interface ImportRequest {
  runes?: RunesRequest;
  spells?: SpellsRequest;
}

export interface ImportedRunes {
  championId: ChampionId;
  variantKey: string;
  pageName: string;
  runes: RuneSelection;
}

export interface ImportedSpells {
  championId: ChampionId;
  variantKey: string;
  /** As written: D, then F. */
  spells: [SpellId, SpellId];
}

export type ImportOutcome<T> = ({ ok: true } & T) | { ok: false; error: ImportErrorCode };

/** One entry per half; null when that half was not asked for. */
export interface ImportResult {
  runes: ImportOutcome<ImportedRunes> | null;
  spells: ImportOutcome<ImportedSpells> | null;
}

export interface ImportDeps {
  runePages: RunePagesPort;
  summonerSpells: SummonerSpellsPort;
  logger: Logger;
}

/** Puts Flash on the key it already has, or else on the one from the settings (D-052). */
export function orderSpells(
  pair: [SpellId, SpellId],
  current: [SpellId, SpellId],
  flashKey: Settings['build']['flashKey'],
): [SpellId, SpellId] {
  const [first, second] = pair;
  if (first !== FLASH_SPELL_ID && second !== FLASH_SPELL_ID) return [first, second];
  const other = first === FLASH_SPELL_ID ? second : first;
  let key = flashKey;
  if (current[0] === FLASH_SPELL_ID) key = 'D';
  else if (current[1] === FLASH_SPELL_ID) key = 'F';
  return key === 'D' ? [FLASH_SPELL_ID, other] : [other, FLASH_SPELL_ID];
}

export class ImportService {
  /** Rune writes run one at a time: two at once could create two Pickwise pages. */
  private runeQueue: Promise<unknown> = Promise.resolve();
  /** Spell writes too, so the last pair asked for wins; apart from the runes, which do not wait. */
  private spellQueue: Promise<unknown> = Promise.resolve();
  /** The champion whose lock was already handled; null when nothing is locked. */
  private handledLock: ChampionId | null = null;

  constructor(private readonly deps: ImportDeps) {}

  /** Each half is tried on its own: one failing does not stop the other. */
  async import(request: ImportRequest): Promise<ImportResult> {
    const [runes, spells] = await Promise.all([
      request.runes ? this.queueRunes(request.runes) : null,
      request.spells ? this.queueSpells(request.spells) : null,
    ]);
    return { runes, spells };
  }

  /**
   * *Import on lock in* (experimental, off by default). Call it when I have locked and the variant to import
   * is known (`recommendedVariant`, D-090); it acts once per locked champion, also when the import fails.
   * With the setting off it does nothing, and turning it on later does not import that lock. Returns null
   * when nothing was imported.
   */
  async importOnLockIn(enabled: boolean, request: ImportRequest & { runes: RunesRequest }) {
    const { championId } = request.runes.variant;
    if (this.handledLock === championId) return null;
    this.handledLock = championId;
    return enabled ? this.import(request) : null;
  }

  /** Champ select ended or was cancelled: the next lock counts again. */
  endLock(): void {
    this.handledLock = null;
  }

  private queueRunes(request: RunesRequest): Promise<ImportOutcome<ImportedRunes>> {
    const run = this.runeQueue.then(() => this.importRunes(request));
    this.runeQueue = run;
    return run;
  }

  private queueSpells(request: SpellsRequest): Promise<ImportOutcome<ImportedSpells>> {
    const run = this.spellQueue.then(() => this.importSpells(request));
    this.spellQueue = run;
    return run;
  }

  /** Never rejects, so the queue keeps going. */
  private async importRunes(request: RunesRequest): Promise<ImportOutcome<ImportedRunes>> {
    const { championName, variant, edit } = request;
    try {
      const page = assembleRunePage(variant, edit, runePageName(championName, variant.name));
      if (!isWellFormedRunePage(page)) return this.fail('runes', 'invalidPage');
      if (!(await this.writePage(page))) return this.fail('runes', 'noPageAvailable');
      return {
        ok: true,
        championId: variant.championId,
        variantKey: variant.key,
        pageName: page.name,
        runes: {
          primaryStyleId: page.primaryStyleId,
          subStyleId: page.subStyleId,
          runeIds: page.runeIds,
        },
      };
    } catch (error) {
      return this.fail('runes', 'clientError', error);
    }
  }

  /** False when there is no page Pickwise may write to (D-027). */
  private async writePage(page: RunePage): Promise<boolean> {
    const { runePages } = this.deps;
    const pages = await runePages.list();
    const own = pages.find((p: RunePageInfo) => p.isEditable && isPickwisePage(p.name));
    if (own) {
      await runePages.replace(own.id, page);
      return true;
    }
    if ((await runePages.capacity()).canAdd) {
      await runePages.replace(null, page);
      return true;
    }
    const third = pages[FALLBACK_PAGE_INDEX];
    if (!third?.isEditable) return false;
    await runePages.replace(third.id, page);
    return true;
  }

  /** Never rejects, like `importRunes`. */
  private async importSpells(request: SpellsRequest): Promise<ImportOutcome<ImportedSpells>> {
    const { championId, variantKey, pair, flashKey } = request;
    if (pair[0] === pair[1] || pair.some((id) => !Number.isInteger(id) || id <= 0))
      return this.fail('spells', 'invalidSpells');
    try {
      const { summonerSpells } = this.deps;
      const current = pair.includes(FLASH_SPELL_ID) ? await summonerSpells.current() : pair;
      const spells = orderSpells(pair, current, flashKey);
      await summonerSpells.set(...spells);
      return { ok: true, championId, variantKey, spells };
    } catch (error) {
      return this.fail('spells', 'clientError', error);
    }
  }

  private fail(half: 'runes' | 'spells', code: ImportErrorCode, error?: unknown) {
    this.deps.logger.warn(SCOPE, `Could not import the ${half}`, {
      code,
      ...(error === undefined ? {} : errorData(error)),
    });
    return { ok: false as const, error: code };
  }
}

function errorData(error: unknown): { error: string } {
  return { error: error instanceof Error ? error.message : String(error) };
}
