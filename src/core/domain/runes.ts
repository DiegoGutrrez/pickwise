import type { BuildVariant, RuneEdit, RunePage, RuneSelection } from './types';

/** Pickwise writes only to its own page: the one whose name starts with this (D-027). */
export const PICKWISE_PAGE_PREFIX = 'Pickwise';

/** A client page has 4 runes of the primary path, 2 of the secondary one and 3 stat shards. */
export const RUNES_PER_PAGE = 9;

/**
 * The page to import for a variant (D-013, D-030, D-052): the variant's own page with the user's edits
 * applied. An edit counts only when it belongs to this champion and variant and is a well-formed page;
 * otherwise the variant's page is used as the source gives it. `name` is the client page name, which the
 * import use case builds with `runePageName` from the names in the static data (the domain has only IDs).
 */
export function assembleRunePage(variant: BuildVariant, edit: RuneEdit | null, name: string): RunePage {
  const edited =
    edit !== null &&
    edit.championId === variant.championId &&
    edit.variantKey === variant.key &&
    isWellFormedRunePage(edit.runes);
  const runes = edited ? edit.runes : variant.runes;
  return {
    name,
    primaryStyleId: runes.primaryStyleId,
    subStyleId: runes.subStyleId,
    runeIds: [...runes.runeIds],
  };
}

/** `Pickwise: <champion> <variant>` (M11), without the variant when it has no name. */
export function runePageName(championName: string, variantName: string | null): string {
  return [`${PICKWISE_PAGE_PREFIX}:`, championName, variantName ?? '']
    .filter((part) => part !== '')
    .join(' ');
}

/** Whether a client page is Pickwise's own (D-027). */
export function isPickwisePage(name: string): boolean {
  return name.startsWith(PICKWISE_PAGE_PREFIX);
}

/**
 * A structural check, without the rune trees: two different paths, nine positive IDs, and the six runes
 * (not the shards, which may repeat) all different.
 */
export function isWellFormedRunePage(runes: RuneSelection): boolean {
  const ids = runes.runeIds;
  if (runes.primaryStyleId === runes.subStyleId) return false;
  if (!(runes.primaryStyleId > 0) || !(runes.subStyleId > 0)) return false;
  if (ids.length !== RUNES_PER_PAGE || ids.some((id) => !Number.isInteger(id) || id <= 0)) return false;
  return new Set(ids.slice(0, 6)).size === 6;
}

/** How many positions of the page differ, for *Edited: N changes* (D-052). */
export function countRuneChanges(source: RuneSelection, edited: RuneSelection): number {
  const length = Math.max(source.runeIds.length, edited.runeIds.length);
  let changes = 0;
  for (let i = 0; i < length; i++) if (source.runeIds[i] !== edited.runeIds[i]) changes += 1;
  return changes;
}
