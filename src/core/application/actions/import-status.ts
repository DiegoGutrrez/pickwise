/** The import status of the build view (D-052): pure functions over what was imported and what is shown. */
import { countRuneChanges } from '../../domain/runes';
import type { ChampionId, RuneSelection } from '../../domain/types';
import type { ImportedRunes, ImportedSpells, ImportResult } from './import-service';

/** What is in the client from Pickwise in this champ select; each half keeps its own variant. */
export interface LastImport {
  championId: ChampionId;
  runes: ImportedRunes | null;
  spells: ImportedSpells | null;
}

/** The variant on screen, with its rune page as shown (the user's edits applied). */
export interface ShownBuild {
  championId: ChampionId;
  variantKey: string;
  runes: RuneSelection;
}

export interface ImportStatus {
  /** `changed`: the runes on screen are no longer the imported ones. */
  state: 'notImported' | 'imported' | 'changed' | 'otherVariant';
  what: 'both' | 'runes' | 'spells' | null;
  /** The rune page written. */
  pageName: string | null;
}

/**
 * Adds what an import wrote. A half that failed or was not asked for keeps what was there, except the runes
 * after a `clientError`: replacing deletes the old page first, so it may be gone.
 */
export function recordImport(previous: LastImport | null, result: ImportResult): LastImport | null {
  const runes = result.runes?.ok ? result.runes : null;
  const spells = result.spells?.ok ? result.spells : null;
  const runesLost = result.runes?.ok === false && result.runes.error === 'clientError';
  const championId = runes?.championId ?? spells?.championId;
  if (championId === undefined) {
    if (!runesLost || !previous?.runes) return previous;
    return previous.spells ? { ...previous, runes: null } : null;
  }
  const kept = previous?.championId === championId ? previous : null;
  const keptRunes = runesLost ? null : (kept?.runes ?? null);
  return {
    championId,
    runes: runes
      ? {
          championId,
          variantKey: runes.variantKey,
          pageName: runes.pageName,
          runes: runes.runes,
        }
      : keptRunes,
    spells: spells
      ? { championId, variantKey: spells.variantKey, spells: spells.spells }
      : (kept?.spells ?? null),
  };
}

/**
 * The runes decide the state; the spells only when no rune page was imported. Spells of another variant than
 * the runes do not count in `what`.
 */
export function importStatus(last: LastImport | null, shown: ShownBuild): ImportStatus {
  const main = last?.runes ?? last?.spells;
  if (!last || !main || last.championId !== shown.championId)
    return { state: 'notImported', what: null, pageName: null };

  const { runes, spells } = last;
  let state: ImportStatus['state'] = 'imported';
  if (main.variantKey !== shown.variantKey) state = 'otherVariant';
  else if (runes && !samePage(runes.runes, shown.runes)) state = 'changed';

  let what: ImportStatus['what'] = 'spells';
  if (runes) what = spells?.variantKey === runes.variantKey ? 'both' : 'runes';
  return { state, what, pageName: runes?.pageName ?? null };
}

function samePage(a: RuneSelection, b: RuneSelection): boolean {
  return (
    a.primaryStyleId === b.primaryStyleId &&
    a.subStyleId === b.subStyleId &&
    countRuneChanges(sortSecondary(a), sortSecondary(b)) === 0
  );
}

/** The two secondary runes are the same page in either order: the editor appends the one clicked. */
function sortSecondary(page: RuneSelection): RuneSelection {
  const ids = page.runeIds;
  const secondary = ids.slice(4, 6).sort((x, y) => x - y);
  return { ...page, runeIds: [...ids.slice(0, 4), ...secondary, ...ids.slice(6)] };
}
