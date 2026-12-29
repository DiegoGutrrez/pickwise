/*
 * The jungle companion of a build (D-151): the item a jungler starts with, which grows into a bonus. Unlike
 * the support upgrades, the sources give it build by build, as part of the starting items.
 */
import type { BuildVariant, ItemId, ItemSetStats } from './types';

/** What each companion is good for once fully grown, from its own text. */
export type CompanionAim = 'stick' | 'roam' | 'shield';
const SCORCHCLAW: ItemId = 1101;
const GUSTWALKER: ItemId = 1102;
const MOSSTOMPER: ItemId = 1103;
export const COMPANION_AIMS: ReadonlyMap<ItemId, CompanionAim> = new Map([
  [SCORCHCLAW, 'stick'],
  [GUSTWALKER, 'roam'],
  [MOSSTOMPER, 'shield'],
]);
/** Data Dragon has each companion twice; the sources use the first ID. */
const SAME_AS: ReadonlyMap<ItemId, ItemId> = new Map([
  [1105, MOSSTOMPER],
  [1106, GUSTWALKER],
  [1107, SCORCHCLAW],
]);

/** 🧪 A companion is an option from this share of the build's games and this many games, as in D-132. */
const MIN_COMPANION_SHARE = 0.1;
const MIN_COMPANION_GAMES = 20;

const companionIn = (items: Iterable<ItemId>): ItemId | null => {
  for (const id of items) {
    const companion = SAME_AS.get(id) ?? id;
    if (COMPANION_AIMS.has(companion)) return companion;
  }
  return null;
};

/** Whether I carry a companion. It leaves the inventory once fully grown. */
export const hasCompanion = (owned: Iterable<ItemId>): boolean => companionIn(owned) !== null;

export interface JungleCompanion {
  itemId: ItemId;
  /** Its share among the companions taken with this build, 0 to 1. */
  share: number;
}

/** The companions taken with a build, the most taken first: that one is the recommended. */
export function jungleCompanions(build: BuildVariant): JungleCompanion[] {
  if (build.role !== 'JUNGLE') return [];
  const taken = new Map<ItemId, number>();
  for (const { items, games } of build.startingItems) {
    const companion = companionIn(items);
    if (companion !== null && games > 0) taken.set(companion, (taken.get(companion) ?? 0) + games);
  }
  const total = [...taken.values()].reduce((sum, games) => sum + games, 0);
  return [...taken]
    .map(([itemId, games]) => ({ itemId, games, share: games / total }))
    .sort((a, b) => b.games - a.games)
    .filter((c, index) => index === 0 || (c.share >= MIN_COMPANION_SHARE && c.games >= MIN_COMPANION_GAMES))
    .map(({ itemId, share }) => ({ itemId, share }));
}

/**
 * The most played starting items with the recommended companion: with and without a potion are two sets, so
 * the most played set alone may hold another one. Null without companions.
 */
export function jungleStart(build: BuildVariant): ItemSetStats | null {
  const companion = jungleCompanions(build)[0]?.itemId;
  if (companion === undefined) return null;
  const sets = build.startingItems.filter(({ items }) => companionIn(items) === companion);
  return sets.sort((a, b) => b.games - a.games)[0] ?? null;
}
