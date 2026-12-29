/*
 * The support quest item of a build: World Atlas at the start and the upgrade it ends in. The sources leave
 * both out of the builds, so they are added here (D-127).
 */
import { buildFocus } from './focus';
import { jungleStart } from './jungle-item';
import { SUPPORT_ITEM_IDS } from './personal';
import type { BuildVariant, FocusAxis, ItemId, ItemInfo, ItemSetStats, ItemStats } from './types';

export const WORLD_ATLAS: ItemId = 3865;
/** The finished quest: with it in the inventory, the upgrade is free to take in the shop. */
export const QUEST_DONE: ItemId = 3867;
const CELESTIAL_OPPOSITION: ItemId = 3869;
const DREAM_MAKER: ItemId = 3870;
const REALMSPIKE: ItemId = 3871;
const SOLSTICE_SLEIGH: ItemId = 3876;
const BLOODSONG: ItemId = 3877;
/** What each upgrade is good for, from its own effect (D-132). */
export type UpgradeAim = 'survive' | 'protect' | 'poke' | 'chase' | 'focus';
export const UPGRADE_AIMS: ReadonlyMap<ItemId, UpgradeAim> = new Map([
  [CELESTIAL_OPPOSITION, 'survive'],
  [DREAM_MAKER, 'protect'],
  [REALMSPIKE, 'poke'],
  [SOLSTICE_SLEIGH, 'chase'],
  [BLOODSONG, 'focus'],
]);
export const SUPPORT_UPGRADES: readonly ItemId[] = [...UPGRADE_AIMS.keys()];

/** 🧪 An upgrade is an option from this share of the upgrades taken and this many games. */
const MIN_UPGRADE_SHARE = 0.1;
const MIN_UPGRADE_GAMES = 20;

/** 🧪 The upgrade by what the build gives, for a champion no source has upgrade figures of. */
const UPGRADE_BY_FOCUS: Partial<Record<FocusAxis, ItemId>> = {
  durability: CELESTIAL_OPPOSITION,
  healShield: DREAM_MAKER,
  magicDamage: REALMSPIKE,
  physicalDamage: BLOODSONG,
};

/** The most played starting items: with World Atlas first for a support, with their companion for a jungler. */
export function startingSet(build: BuildVariant): ItemSetStats | null {
  const most = [...build.startingItems].sort((a, b) => b.games - a.games)[0];
  if (build.role !== 'UTILITY') return jungleStart(build) ?? most ?? null;
  if (!most) return { items: [WORLD_ATLAS], games: 0, wins: 0 };
  if (most.items.some((id) => SUPPORT_ITEM_IDS.includes(id))) return most;
  return { ...most, items: [WORLD_ATLAS, ...most.items] };
}

export interface SupportUpgrade {
  itemId: ItemId;
  /** Its share among the upgrades my champion's players take, 0 to 1; null when chosen by the build. */
  share: number | null;
}

/**
 * The upgrades my champion's players take, the most taken first: that one is the recommended. By games, not
 * by win rate: the sources only see the upgrade in part of the games, and those are not a fair sample.
 * Empty when not a support.
 */
export function supportUpgrades(
  build: BuildVariant,
  stats: readonly ItemStats[],
  items: ReadonlyMap<ItemId, ItemInfo>,
): SupportUpgrade[] {
  if (build.role !== 'UTILITY') return [];
  const taken = stats
    .filter((s) => SUPPORT_UPGRADES.includes(s.itemId) && s.games > 0)
    .sort((a, b) => b.games - a.games);
  if (taken.length > 0) {
    const total = taken.reduce((sum, s) => sum + s.games, 0);
    return taken
      .map(({ itemId, games }) => ({ itemId, games, share: games / total }))
      .filter((s, index) => index === 0 || (s.share >= MIN_UPGRADE_SHARE && s.games >= MIN_UPGRADE_GAMES))
      .map(({ itemId, share }) => ({ itemId, share }));
  }
  const axis = buildFocus(build, items).find((focus) => UPGRADE_BY_FOCUS[focus.axis] !== undefined)?.axis;
  return [{ itemId: (axis && UPGRADE_BY_FOCUS[axis]) ?? CELESTIAL_OPPOSITION, share: null }];
}
