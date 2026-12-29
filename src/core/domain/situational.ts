/*
 * What to buy for this game with a build (D-139, D-144, D-145). The sources say how good each item is with
 * my champion; `game-value.ts` says how much more or less it is worth against this team. The sum of both
 * picks the item of each place and the boots. 🧪 The margins are to be tuned in real games.
 */
import { ANSWERS, woundItem, type Need, type NeedKind } from './advice';
import { buildFocus, buildItems, STAT_GOLD } from './focus';
import { NO_FIT, type GameValue, type ItemFit } from './game-value';
import { finishedBoots } from './in-game';
import { HAS_WOUNDS } from './item-effects';
import { bootsStats, DEFENSIVE_BOOTS, MIN_BOOTS_SHARE, trustedImpact } from './item-groups';
import {
  canBuy,
  isLegendary,
  itemOrder,
  lateItems,
  slotOptions,
  type ItemOrder,
  type ItemSlot,
  type SlotAdvice,
} from './item-order';
import type { BuildVariant, ItemId, ItemInfo, ItemStats } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;

/** What the next items of my build have over the rest, in order: another must be better by more than this. */
const OWN_POINTS: readonly number[] = [1.5, 1, 0.5];
/**
 * What an item must have over the build's own to be recommended instead, in points: an item of a later place
 * of the build needs less than one from outside (D-144).
 */
const SWAP_POINTS = { later: 1.5, outside: 2.5 } as const;
/** Of those points, at least these come from this game: a better win rate alone never changes the build. */
const SWAP_GAME = 1.5;
/** What was recommended in the last reading needs this much less, so it does not jump back and forth. */
const HELD_POINTS = 0.75;
/** From how many points a reason is worth saying. */
const REASON_POINTS = 0.8;
/**
 * What defensive boots must have over the build's own, in points (D-154): the first figure when this share of
 * the build's players buy them, and so much more or less each time they are half or twice as common. With
 * these figures they are recommended in about as many games as they are bought.
 */
const BOOTS_POINTS = { usual: 2, share: 0.17, perHalf: 0.5 } as const;
/**
 * Items bought this many places later on average are not recommended in a place (D-154): Guardian Angel is the
 * last item of games already won, which is where its win rate comes from.
 */
const TOO_SOON = 2;
/** An item my champion's players buy at least this often counts as one they buy. */
const BOUGHT_SHARE = 0.01;
/**
 * An item few of my champion's players buy starts behind: this much for each time it is half as common as
 * an ordinary choice, and at most. They may know something the stats do not say.
 */
const COMMON_SHARE = 0.06;
const RARE_POINTS = 0.6;
const MOST_RARE_POINTS = 2;
/**
 * What 1,000 gold less in damage stats costs to a build made to deal damage. How much a build is so goes by
 * the damage stats of its items, in gold each: none at the first figure, all at the second. So an AP
 * Malphite keeps his damage and a tank one does not care. Each item without damage already in a late place
 * makes the next one cost as much again: one against this team is fine, three are another build.
 */
const DAMAGE_POINTS = 1.2;
const DAMAGE_BUILD = { none: 1000, all: 2100 } as const;
/** Mejai's Soulstealer: bought when winning, so its win rate says nothing about whether to buy it. */
const WIN_MORE: readonly ItemId[] = [3041];
/** Items under *Fits this game*, so they can be read at a glance. */
const MAX_OPTIONS = 4;

const DAMAGE_STATS = Object.entries({
  ...STAT_GOLD.physicalDamage,
  ...STAT_GOLD.magicDamage,
  ...STAT_GOLD.attackSpeed,
  ...STAT_GOLD.crit,
  ...STAT_GOLD.penetration,
});
const damageGold = (item: ItemInfo | undefined) =>
  DAMAGE_STATS.reduce((sum, [key, price]) => sum + (item?.stats[key] ?? 0) * price, 0);

/** What this game says, for every build. Without a reading, nothing. */
export interface GameAsk {
  needs: readonly Need[];
  value: GameValue | null;
  /** What was recommended in the last reading. */
  held?: ReadonlySet<ItemId>;
}

export interface SituationalOption {
  itemId: ItemId;
  need: NeedKind;
  /** Worth buying before the core is finished. */
  early: boolean;
}

export interface BootsPick {
  /** The build's own pair. */
  own: ItemId;
  pick: ItemId;
  need: NeedKind;
}

export interface Situational {
  /** The need an item answers in this game with the items of `before`; null for none. */
  need: (itemId: ItemId, before?: readonly ItemId[]) => NeedKind | null;
  /** What an item gains or loses in this game, with the items of `before`. */
  fit: (itemId: ItemId, before?: readonly ItemId[]) => ItemFit;
  /** The best item per need, the most pressing need first. */
  options: SituationalOption[];
  order: ItemOrder;
  slots: ItemSlot[];
  /** The next place to fill after the core. */
  open: ItemSlot | null;
  /** The boots to buy instead of the build's; null to stay with them. */
  boots: BootsPick | null;
  /** Everything recommended now, to hold it in the next reading. */
  picks: ReadonlySet<ItemId>;
}

export function situational(
  { needs, value, held = new Set() }: GameAsk,
  build: BuildVariant,
  stats: readonly ItemStats[],
  owned: ReadonlySet<ItemId>,
  items: Items,
): Situational {
  const fit = (id: ItemId, before: readonly ItemId[] = []): ItemFit =>
    value
      ? value.fit(
          id,
          [...new Set([...owned, ...before])].filter((other) => other !== id),
        )
      : NO_FIT;
  /** The main reason to buy it, among what this game asks for. */
  const need = (id: ItemId, before: readonly ItemId[] = []): NeedKind | null => {
    const { reasons } = fit(id, before);
    const points = (kind: NeedKind) => reasons[kind] ?? 0;
    return (
      needs
        .map(({ kind }) => kind)
        .filter((kind) => points(kind) >= REASON_POINTS)
        .sort((a, b) => points(b) - points(a))[0] ?? null
    );
  };

  const planned = itemOrder(build, owned, items);
  const boots = bootsFor(build, planned, { fit, need, held }, owned, items);
  const order: ItemOrder = boots
    ? { ...planned, path: planned.path.map((id) => (id === boots.own ? boots.pick : id)) }
    : planned;
  const { path, coreSize } = order;

  /* How good an item is with my champion in any game: how it wins, and whether its players trust it. */
  const usual = new Map(
    stats.map((s) => {
      const halves = Math.max(0, Math.log2(COMMON_SHARE / Math.max(0.0001, s.pickRate ?? COMMON_SHARE)));
      return [s.itemId, trustedImpact(s) - Math.min(MOST_RARE_POINTS, RARE_POINTS * halves)];
    }),
  );
  const mine = path.slice(coreSize).filter((id) => canBuy(id, owned, items));
  const whole = buildItems(build).flatMap((id) =>
    isLegendary(id, items) ? [damageGold(items.get(id))] : [],
  );
  const average = whole.reduce((sum, gold) => sum + gold, 0) / Math.max(1, whole.length);
  const part = (average - DAMAGE_BUILD.none) / (DAMAGE_BUILD.all - DAMAGE_BUILD.none);
  const perGold = value ? (Math.min(1, Math.max(0, part)) * DAMAGE_POINTS) / 1000 : 0;
  const ownCore = new Set(path.slice(0, coreSize));
  const harmless = (id: ItemId) =>
    !ownCore.has(id) && isLegendary(id, items) && damageGold(items.get(id)) < DAMAGE_BUILD.none;
  /** The damage an item gives after those of `before`, in points for what this build is for. */
  const damage = (id: ItemId, before: readonly ItemId[] = []) =>
    perGold * damageGold(items.get(id)) * (1 + [...new Set([...owned, ...before])].filter(harmless).length);
  const score = (id: ItemId, before: readonly ItemId[] = []) =>
    (usual.get(id) ?? 0) + (OWN_POINTS[mine.indexOf(id)] ?? 0) + damage(id, before) + fit(id, before).points;

  const usualPlace = new Map(build.situational?.map((s) => [s.itemId, s.averageIndex]));
  const tooSoon = (id: ItemId, before: readonly ItemId[]) =>
    !path.includes(id) && (usualPlace.get(id) ?? 0) - before.length >= TOO_SOON;

  /* The build's own item stays unless another suits this game clearly better, and wins about as much. */
  const swap: SlotAdvice['swap'] = (own, options, before) => {
    const ofOwn = fit(own, before).points;
    const lead = (id: ItemId) => {
      const better = fit(id, before).points - ofOwn;
      const less = Math.min(0, damage(id, before) - damage(own, before));
      const points = better + less + (usual.get(id) ?? 0) - (usual.get(own) ?? 0);
      const least = path.includes(id) ? SWAP_POINTS.later : SWAP_POINTS.outside;
      const hold = held.has(id) && !held.has(own) ? HELD_POINTS : 0;
      /* Either it answers something, or the build's own is wasted in this game. */
      const reason = need(id, before) !== null || ofOwn <= -SWAP_GAME;
      return reason && better >= SWAP_GAME - hold && points >= least - hold ? points : null;
    };
    return (
      options
        .flatMap((id) => {
          const points = id === own || WIN_MORE.includes(id) || tooSoon(id, before) ? null : lead(id);
          return points === null ? [] : [{ id, points }];
        })
        .sort((a, b) => b.points - a.points)[0]?.id ?? null
    );
  };

  /* The choice comes from the next place to fill, so *Buy next* and the options say the same. */
  const late = lateItems(build, stats, items);
  const slots = slotOptions(build, order, late, owned, items, value ? { need, score, swap } : null);
  const open = slots.find(({ pick }) => pick !== null) ?? null;
  const best = (kind: NeedKind) => {
    if (!open) return undefined;
    const { options, pick, before } = open;
    if (pick !== null && need(pick, before) === kind) return pick;
    return options
      .map((o) => o.itemId)
      .filter((id) => need(id, before) === kind && !tooSoon(id, before))
      .sort((x, y) => score(y, before) - score(x, before))[0];
  };
  const coreDone = path.slice(0, coreSize).every((id) => !canBuy(id, owned, items));
  const inSlots = new Set(build.slots.flatMap((slot) => slot.options.map((o) => o.itemId)));
  const buys = (id: ItemId) =>
    inSlots.has(id) || stats.some((s) => s.itemId === id && (s.pickRate ?? 0) >= BOUGHT_SHARE);

  const options: SituationalOption[] = [];
  const add = (itemId: ItemId | undefined, kind: NeedKind, early: boolean) => {
    if (itemId !== undefined && options.length < MAX_OPTIONS && !options.some((o) => o.itemId === itemId)) {
      options.push({ itemId, need: kind, early });
    }
  };
  if (value) {
    for (const { kind } of needs) {
      if (kind === 'heal') {
        const finished = [...owned].some((id) => HAS_WOUNDS.includes(id) && isLegendary(id, items));
        if (finished) continue;
        /* The cheap component until the core is done, then the item it builds into. */
        const full = best(kind);
        const cheap = !coreDone || full === undefined;
        add(cheap ? woundItem(buildFocus(build, items)) : full, kind, cheap);
        continue;
      }
      if (boots?.need === kind && !coreDone) add(boots.pick, kind, false);
      const answer = ANSWERS[kind];
      if (answer !== undefined && buys(answer) && need(answer) === kind) add(answer, kind, true);
      else add(best(kind), kind, false);
    }
  }
  const picks = new Set([
    ...slots.flatMap(({ pick }) => (pick === null ? [] : [pick])),
    ...(boots ? [boots.pick] : []),
  ]);
  return { need, fit, options, order, slots, open, boots, picks };
}

/**
 * The defensive boots when this game asks for them more than for the build's own (D-145), and only a pair the
 * build's players do buy (D-154).
 */
function bootsFor(
  build: BuildVariant,
  { path }: ItemOrder,
  { fit, need, held }: Pick<Situational, 'fit' | 'need'> & { held: ReadonlySet<ItemId> },
  owned: ReadonlySet<ItemId>,
  items: Items,
): BootsPick | null {
  if (finishedBoots(owned, items) !== null) return null;
  const own = path.find((id) => items.get(id)?.tags.includes('Boots'));
  if (own === undefined) return null;
  const usual = fit(own).points;
  const ofOwn = bootsStats(build, own, items);
  const found = DEFENSIVE_BOOTS.flatMap((id) => {
    const stats = bootsStats(build, id, items);
    if (id === own || !items.has(id) || !stats || stats.share < MIN_BOOTS_SHARE) return [];
    const why = need(id);
    const least = BOOTS_POINTS.usual + BOOTS_POINTS.perHalf * Math.log2(BOOTS_POINTS.share / stats.share);
    const wins = ofOwn && ofOwn.share > 0 ? stats.winRate - ofOwn.winRate : 0;
    const points = fit(id).points - usual + wins;
    return why !== null && points >= least - (held.has(id) ? HELD_POINTS : 0) ? [{ id, why, points }] : [];
  }).sort((a, b) => b.points - a.points)[0];
  return found ? { own, pick: found.id, need: found.why } : null;
}

/** The items of a build that answer what this game asks for, one per need at most. */
export function answersOf(
  ofBuild: readonly ItemId[],
  options: readonly SituationalOption[],
  { fit }: Pick<Situational, 'fit'>,
): ItemId[] {
  const found = options.flatMap(({ need, itemId }) => {
    if (ofBuild.includes(itemId)) return [itemId];
    const other = ofBuild.find((id) => (fit(id).reasons[need] ?? 0) >= REASON_POINTS);
    return other === undefined ? [] : [other];
  });
  return [...new Set(found)];
}
