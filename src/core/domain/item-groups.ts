/*
 * The situational items of a champion, sorted by what they are for (D-128): against AD, against AP, against
 * crowd control… What an item is for comes from its own stats; which items count, from what the champion's
 * players buy. It says nothing about the game being played: that is `advice.ts`.
 */
import { woundItem } from './advice';
import { allyEffects, buildFocus } from './focus';
import { HAS_WOUNDS } from './item-effects';
import { SUPPORT_ITEM_IDS } from './personal';
import type { BuildVariant, ItemId, ItemInfo, ItemStats } from './types';

export const ITEM_USES = [
  'armor',
  'magicResist',
  'crowdControl',
  'antiHeal',
  'healShield',
  'penetration',
  'health',
  'damage',
] as const;
export type ItemUse = (typeof ITEM_USES)[number];

/** 🧪 From how much of a stat an item is for it. */
const MIN_HEALTH = 350;
const MIN_ATTACK_DAMAGE = 50;
const MIN_ABILITY_POWER = 60;

/** 🧪 An item counts with this share of the champion's purchases and this many games. */
export const MIN_ITEM_SHARE = 0.005;
export const MIN_ITEM_GAMES = 50;
/** 🧪 The impact of an item with this many games counts half when sorting: small samples jump around. */
const HALF_TRUST_GAMES = 1000;
/**
 * Plated Steelcaps and Mercury's Treads: the cheapest answers to AD and AP. The item figures have boots in a
 * handful of games, so they go first, without an impact.
 */
export const DEFENSIVE_BOOTS: readonly ItemId[] = [3047, 3111];
/**
 * 🧪 A pair fewer players of the build buy than this is not for this champion (D-154): one game in seven is
 * heavy on AD, so they pass on it even then.
 */
export const MIN_BOOTS_SHARE = 0.02;
/** Items per use, without the boots. */
export const ITEMS_PER_USE = 3;

type Items = ReadonlyMap<ItemId, ItemInfo>;

export interface GroupedItem {
  itemId: ItemId;
  /** Win rate impact in points (D-015); null when no source gives it, as with boots. */
  impact: number | null;
  games: number | null;
}

export interface ItemGroup {
  use: ItemUse;
  items: GroupedItem[];
}

/** The impact to sort by: the fewer the games, the closer to zero. */
export const trustedImpact = ({ winRateImpact, games }: ItemStats): number =>
  ((winRateImpact ?? 0) * games) / (games + HALF_TRUST_GAMES);

/** How a pair of boots does with a build: the share of its players who buy it, and its win rate in percent. */
export interface BootsStats {
  share: number;
  winRate: number;
}

/**
 * From everything bought with the build; without that list, from its cores. Null when the source says
 * nothing about the boots of this build.
 */
export function bootsStats(build: BuildVariant, id: ItemId, items: Items): BootsStats | null {
  const isBoots = (other: ItemId) => items.get(other)?.tags.includes('Boots') ?? false;
  const known = build.situational
    ? build.situational.filter((s) => isBoots(s.itemId))
    : build.core.filter((set) => set.items.some(isBoots));
  const all = known.reduce((sum, { games }) => sum + games, 0);
  if (all === 0) return null;
  const mine = known.filter((s) => ('itemId' in s ? s.itemId === id : s.items.includes(id)));
  const games = mine.reduce((sum, s) => sum + s.games, 0);
  const wins = mine.reduce((sum, s) => sum + s.wins, 0);
  return { share: games / all, winRate: games > 0 ? (100 * wins) / games : 0 };
}

/** What an item is for, from its stats and effects. An item can be for several things. */
export function itemUses(item: ItemInfo): ItemUse[] {
  const stat = (key: string) => item.stats[key] ?? 0;
  const is: Record<ItemUse, boolean> = {
    armor: stat('FlatArmorMod') > 0,
    magicResist: stat('FlatSpellBlockMod') > 0,
    crowdControl: item.tags.includes('Tenacity'),
    antiHeal: HAS_WOUNDS.includes(item.id),
    healShield: stat('HealAndShieldPower') > 0 || allyEffects(item) > 0,
    penetration: stat('ArmorPenetrationPercent') > 0 || stat('MagicPenetrationPercent') > 0,
    health: stat('FlatHPPoolMod') >= MIN_HEALTH,
    damage:
      stat('FlatPhysicalDamageMod') >= MIN_ATTACK_DAMAGE || stat('FlatMagicDamageMod') >= MIN_ABILITY_POWER,
  };
  return ITEM_USES.filter((use) => is[use]);
}

/** The items my champion's players buy, by use, the best first. Uses with no item are left out. */
export function itemGroups(
  build: BuildVariant,
  stats: readonly ItemStats[],
  items: Items,
  { boots = true }: { boots?: boolean } = {},
): ItemGroup[] {
  if (stats.length === 0) return [];
  const isBoots = (id: ItemId) => items.get(id)?.tags.includes('Boots') ?? false;
  const bought = stats
    .filter(
      (s) =>
        s.games >= MIN_ITEM_GAMES &&
        (s.pickRate ?? 0) >= MIN_ITEM_SHARE &&
        !SUPPORT_ITEM_IDS.includes(s.itemId) &&
        !isBoots(s.itemId),
    )
    .sort((a, b) => trustedImpact(b) - trustedImpact(a))
    .map((s): GroupedItem => ({ itemId: s.itemId, impact: s.winRateImpact, games: s.games }));
  const theyBuy = (id: ItemId) => (bootsStats(build, id, items)?.share ?? 1) >= MIN_BOOTS_SHARE;
  const pairs = boots
    ? DEFENSIVE_BOOTS.filter(theyBuy).map((itemId) => ({ itemId, impact: null, games: null }))
    : [];

  const usedFor = (use: ItemUse) => (entry: GroupedItem) => {
    const item = items.get(entry.itemId);
    return item !== undefined && itemUses(item).includes(use);
  };
  return ITEM_USES.flatMap((use): ItemGroup[] => {
    const found = [...pairs.filter(usedFor(use)), ...bought.filter(usedFor(use)).slice(0, ITEMS_PER_USE)];
    /* The cheap anti-heal components rarely show in the figures. */
    if (use === 'antiHeal' && found.length === 0) {
      found.push({ itemId: woundItem(buildFocus(build, items)), impact: null, games: null });
    }
    return found.length > 0 ? [{ use, items: found }] : [];
  });
}
