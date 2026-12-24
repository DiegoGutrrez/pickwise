import { SHARD_SLOT, type RuneOptionView, type RuneSelection, type RuneTreeView } from '../../../shared/contract';

/**
 * The rune editor's rules, as the client applies them (D-052). Pure: the view turns a click into a new
 * page and sends it as `editRunes`; main keeps it for this champ select only (D-089).
 *
 * `runeIds` follows the client's order: keystone, three primary runes, two secondary runes, three shards.
 */
export interface PageParts {
  primary: number;
  secondary: number;
  keystone: number;
  runes: [number, number, number];
  secondaryRunes: number[];
  shards: [number, number, number];
}

export type RuneSlot = 'keystone' | 'rune' | 'secondary' | 'shard';

const at = (ids: number[], index: number): number => ids[index] ?? 0;

export function splitPage(page: RuneSelection): PageParts {
  const ids = page.runeIds;
  return {
    primary: page.primaryStyleId,
    secondary: page.subStyleId,
    keystone: at(ids, 0),
    runes: [at(ids, 1), at(ids, 2), at(ids, 3)],
    secondaryRunes: ids.slice(4, 6),
    shards: [at(ids, 6), at(ids, 7), at(ids, 8)],
  };
}

export function joinPage(parts: PageParts): RuneSelection {
  return {
    primaryStyleId: parts.primary,
    subStyleId: parts.secondary,
    runeIds: [parts.keystone, ...parts.runes, ...parts.secondaryRunes, ...parts.shards],
  };
}

const treeOf = (trees: RuneTreeView[], id: number) => trees.find((tree) => tree.id === id);

/** The row (1 to 3) of a secondary rune in its tree, or −1. */
function rowOf(tree: RuneTreeView | undefined, runeId: number): number {
  if (!tree) return -1;
  return tree.slots.findIndex((slot, index) => index > 0 && slot.includes(runeId));
}

/** Whether an option's stats are about this place of the page; a source without slots speaks for all the runes. */
function isAbout(option: RuneOptionView, slot: RuneSlot, row: number): boolean {
  if (slot === 'shard') return option.slot === SHARD_SLOT + row;
  if (option.slot === undefined) return true;
  if (slot === 'secondary') return option.slot === 4 || option.slot === 5;
  return option.slot === (slot === 'keystone' ? 0 : row);
}

/**
 * The stats of a rune in one place of the page. The same rune can be a primary or a secondary pick, with very
 * different numbers; as a secondary it can be the first or the second pick, never both, so those two add up.
 */
export function statsAt(
  options: RuneOptionView[],
  slot: RuneSlot,
  row: number,
  runeId: number,
): Pick<RuneOptionView, 'pickRate' | 'winRate'> | null {
  const found = options.filter((option) => option.runeId === runeId && isAbout(option, slot, row));
  if (found.length <= 1) return found[0] ?? null;
  const known = found.filter((option) => option.winRate !== null);
  const weight = known.reduce((sum, option) => sum + option.pickRate, 0);
  return {
    pickRate: found.reduce((sum, option) => sum + option.pickRate, 0),
    winRate:
      weight > 0
        ? known.reduce((sum, option) => sum + (option.winRate ?? 0) * option.pickRate, 0) / weight
        : (known[0]?.winRate ?? null),
  };
}

/** The option of a row this variant takes most, for a path change; the first one when there are no stats. */
export function mostTaken(ids: number[], options: RuneOptionView[], slot: RuneSlot, row: number): number {
  let best = ids[0] ?? 0;
  let rate = -1;
  for (const id of ids) {
    const option = statsAt(options, slot, row, id);
    if (option && option.pickRate > rate) {
      rate = option.pickRate;
      best = id;
    }
  }
  return best;
}

/** Light one option of a row. */
export function setRune(page: RuneSelection, trees: RuneTreeView[], slot: RuneSlot, row: number, runeId: number): RuneSelection {
  const parts = splitPage(page);
  if (slot === 'keystone') parts.keystone = runeId;
  if (slot === 'rune' && row >= 1 && row <= 3) parts.runes[row - 1] = runeId;
  if (slot === 'shard' && row >= 0 && row <= 2) parts.shards[row] = runeId;
  if (slot === 'secondary') {
    // Two runes from two different rows: one per row, and the older one goes when a third row is picked.
    const tree = treeOf(trees, parts.secondary);
    const kept = parts.secondaryRunes.filter((id) => rowOf(tree, id) !== row);
    if (kept.length >= 2) kept.shift();
    parts.secondaryRunes = [...kept, runeId];
  }
  return joinPage(parts);
}

/** Change the primary or the secondary path, as the client does. */
export function setPath(
  page: RuneSelection,
  trees: RuneTreeView[],
  which: 'primary' | 'secondary',
  treeId: number,
  options: RuneOptionView[],
): RuneSelection {
  const parts = splitPage(page);
  const bestSecondary = (id: number, keep?: number[]): number[] => {
    const tree = treeOf(trees, id);
    if (!tree) return [];
    const minor = tree.slots.slice(1).flat();
    if (keep && keep.length === 2 && keep.every((rune) => minor.includes(rune))) return keep;
    return [1, 2].map((index) => mostTaken(tree.slots[index] ?? [], options, 'secondary', index));
  };

  if (which === 'primary') {
    if (treeId === parts.primary) return page;
    const tree = treeOf(trees, treeId);
    if (!tree) return page;
    if (treeId === parts.secondary) parts.secondary = parts.primary;
    parts.primary = treeId;
    parts.keystone = mostTaken(tree.slots[0] ?? [], options, 'keystone', 0);
    parts.runes = [1, 2, 3].map((index) => mostTaken(tree.slots[index] ?? [], options, 'rune', index)) as PageParts['runes'];
    if (parts.secondary === parts.primary) parts.secondary = trees.find((t) => t.id !== treeId)?.id ?? parts.secondary;
    parts.secondaryRunes = bestSecondary(parts.secondary, parts.secondaryRunes);
  } else {
    if (treeId === parts.primary || treeId === parts.secondary) return page;
    parts.secondary = treeId;
    parts.secondaryRunes = bestSecondary(treeId);
  }
  return joinPage(parts);
}

/** How many choices differ from the recommended page: *Edited: N changes* (D-052). */
export function countChanges(page: RuneSelection, recommended: RuneSelection): number {
  const a = splitPage(page);
  const b = splitPage(recommended);
  let changes = 0;
  if (a.keystone !== b.keystone) changes += 1;
  a.runes.forEach((id, index) => {
    if (id !== b.runes[index]) changes += 1;
  });
  changes += a.secondaryRunes.filter((id) => !b.secondaryRunes.includes(id)).length;
  a.shards.forEach((id, index) => {
    if (id !== b.shards[index]) changes += 1;
  });
  return changes;
}

/** Whether one lit option differs from the recommended page (the small amber dot). */
export function isChanged(slot: RuneSlot, row: number, runeId: number, recommended: RuneSelection): boolean {
  const b = splitPage(recommended);
  if (slot === 'shard') return b.shards[row] !== runeId;
  return !(runeId === b.keystone || b.runes.includes(runeId) || b.secondaryRunes.includes(runeId));
}
