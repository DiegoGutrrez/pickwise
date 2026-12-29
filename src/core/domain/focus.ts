import { recommendedCore } from './builds';
import type { BuildFocus, BuildVariant, FocusAxis, FocusMarks, ItemId, ItemInfo } from './types';

/*
 * The build focus (D-055, D-090): what the whole build gives, on nine axes, 1 to 3 marks each, as a guide
 * for whoever does not know the items. Each item's stats are turned into gold (what the basic item that
 * gives the stat costs per point) and summed per axis over the build's items; an axis gets marks by its
 * share of the build's total. Passive effects are not counted, except heals and shields for allies. The stats
 * that Data Dragon only gives in the text are added by the static data adapter (`mapDdragonItems`).
 */

/** 🧪 Gold per point of each stat, from the basic items (Long Sword, Ruby Crystal, Serrated Dirk…). */
export const STAT_GOLD: Readonly<Record<FocusAxis, Readonly<Record<string, number>>>> = {
  physicalDamage: { FlatPhysicalDamageMod: 35 },
  magicDamage: { FlatMagicDamageMod: 20 },
  attackSpeed: { PercentAttackSpeedMod: 2_500 },
  crit: { FlatCritChanceMod: 4_000, CriticalStrikeDamage: 25 },
  penetration: {
    Lethality: 30,
    ArmorPenetrationPercent: 42,
    MagicPenetration: 45,
    MagicPenetrationPercent: 46,
  },
  durability: { FlatHPPoolMod: 2.67, FlatArmorMod: 20, FlatSpellBlockMod: 18 },
  healShield: { HealAndShieldPower: 50 },
  lifeSteal: { PercentLifeStealMod: 5_400, Omnivamp: 54 },
  abilityHaste: { AbilityHaste: 50 },
};

/** 🧪 Gold for each kind of effect an item has for allies (one for heals, one for shields). */
export const ALLY_EFFECT_GOLD = 750;

/** 🧪 Minimum share of the build's stat gold for 1, 2 and 3 marks. */
export const FOCUS_SHARES = [0.1, 0.2, 0.35] as const;

/** How many axes are shown at most, the strongest first. */
export const MAX_FOCUS_AXES = 4;

const AXES = Object.keys(STAT_GOLD) as FocusAxis[];

/** The focus of a build variant, from its own items. */
export function buildFocus(variant: BuildVariant, items: ReadonlyMap<ItemId, ItemInfo>): BuildFocus {
  return focusOfItems(buildItems(variant), items);
}

/** The focus of any list of items. Items missing from the static data count as nothing. */
export function focusOfItems(itemIds: readonly ItemId[], items: ReadonlyMap<ItemId, ItemInfo>): BuildFocus {
  const gold = new Map<FocusAxis, number>(AXES.map((axis) => [axis, 0]));
  let total = 0;
  for (const id of itemIds) {
    const item = items.get(id);
    if (item === undefined) continue;
    for (const axis of AXES) {
      let value = 0;
      for (const [stat, price] of Object.entries(STAT_GOLD[axis])) value += (item.stats[stat] ?? 0) * price;
      if (axis === 'healShield') value += allyEffects(item) * ALLY_EFFECT_GOLD;
      gold.set(axis, (gold.get(axis) ?? 0) + value);
      total += value;
    }
  }
  if (!(total > 0)) return [];
  return [...gold]
    .sort(([, a], [, b]) => b - a)
    .flatMap(([axis, value]) => {
      const marks = marksOf(value / total);
      return marks === null ? [] : [{ axis, marks }];
    })
    .slice(0, MAX_FOCUS_AXES);
}

/** The build's own items, in buy order: the recommended core, then the most played option of each later slot. */
export function buildItems(variant: BuildVariant): ItemId[] {
  const out: ItemId[] = [];
  const core = recommendedCore(variant.core, variant.games);
  for (const id of core?.items ?? []) if (!out.includes(id)) out.push(id);
  for (const slot of [...variant.slots].sort((a, b) => a.slot - b.slot)) {
    const option = mostPlayed(slot.options.filter((o) => !out.includes(o.itemId)));
    if (option !== undefined) out.push(option.itemId);
  }
  return out;
}

function mostPlayed<T extends { games: number }>(list: readonly T[]): T | undefined {
  return list.reduce<T | undefined>(
    (best, next) => (best === undefined || next.games > best.games ? next : best),
    undefined,
  );
}

/** Heals and shields for allies, not the ones an item gives to its owner (English text only, D-032). */
export function allyEffects(item: ItemInfo): number {
  if (!/\b(?:ally|allies|allied)\b/i.test(item.description)) return 0;
  return (/<healing>/i.test(item.description) ? 1 : 0) + (/<shield>/i.test(item.description) ? 1 : 0);
}

function marksOf(share: number): FocusMarks | null {
  if (share >= FOCUS_SHARES[2]) return 3;
  if (share >= FOCUS_SHARES[1]) return 2;
  return share >= FOCUS_SHARES[0] ? 1 : null;
}
