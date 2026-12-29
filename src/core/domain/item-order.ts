/*
 * The item order of a build against what I have bought (D-138). What I buy takes the next place, whether the
 * build has it or not; the rest of the build follows and the last item drops out. An item I have, or one the
 * game does not let me buy with it, is never offered again.
 */
import { recommendedCore } from './builds';
import { buildItems } from './focus';
import { finishedBoots, hasItem, withMyBoots } from './in-game';
import { MIN_ITEM_GAMES, MIN_ITEM_SHARE, trustedImpact } from './item-groups';
import { SUPPORT_ITEM_IDS } from './personal';
import type { BuildVariant, ItemId, ItemInfo, ItemOptionStats, ItemStats } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;

/** Options per place, the build's own item among them. */
export const OPTIONS_PER_SLOT = 3;
/** A finished item from this price counts as a legendary. */
const LEGENDARY_GOLD = 1600;
/** 🧪 Items bought earlier than this on average (0 is the first item) are not offered after the core. */
const LATE_FROM = 2;

/** The game sells only one item of each of these passives. */
const ONE_OF_A_KIND = ['Spellblade', 'Lifeline', 'Manaflow', 'Immolate', 'Cleave', 'Annul'].map(
  (name) => `<passive>${name}</passive>`,
);
/** Last Whisper's items, one per build too; their descriptions share no passive. */
const LAST_WHISPER: readonly ItemId[] = [3033, 3036, 6694];

/** The two items cannot be in the same inventory. */
export function excludes(a: ItemId, b: ItemId, items: Items): boolean {
  if (a === b) return false;
  if (LAST_WHISPER.includes(a) && LAST_WHISPER.includes(b)) return true;
  const [one, other] = [items.get(a)?.description ?? '', items.get(b)?.description ?? ''];
  return ONE_OF_A_KIND.some((passive) => one.includes(passive) && other.includes(passive));
}

const isBoots = (id: ItemId, items: Items) => items.get(id)?.tags.includes('Boots') ?? false;

/** A finished item that takes a place of the build: no boots, components or support items. */
export function isLegendary(id: ItemId, items: Items): boolean {
  const info = items.get(id);
  return (
    info !== undefined &&
    info.into.length === 0 &&
    info.gold.total >= LEGENDARY_GOLD &&
    !isBoots(id, items) &&
    !SUPPORT_ITEM_IDS.includes(id)
  );
}

/** Places after the core: the 4th, 5th and 6th item. */
const LATE_PLACES = 3;

/**
 * A bot laner's quest gives the boots a slot of their own, so there is a 7th item (D-148). Without boots in
 * the build (Cassiopeia) that slot stays empty.
 */
const latePlaces = (build: BuildVariant, planned: readonly ItemId[], items: Items) =>
  LATE_PLACES + (build.role === 'BOTTOM' && planned.some((id) => isBoots(id, items)) ? 1 : 0);

export interface ItemOrder {
  /** The items in order: the core's places first, then the later ones. */
  path: ItemId[];
  /** How many places the core has. */
  coreSize: number;
  /** How many places there are after it. */
  latePlaces: number;
  /** The core is still the build's, so its win rate holds. */
  ownCore: boolean;
}

/** The order to follow from here. Boots keep the place the build gives them. */
export function itemOrder(build: BuildVariant, owned: ReadonlySet<ItemId>, items: Items): ItemOrder {
  const planned = withMyBoots(buildItems(build), owned, items);
  const coreSize = recommendedCore(build.core, build.games)?.items.length ?? 0;
  const bought = (id: ItemId) => hasItem(id, owned, items);
  const extras = [...owned].filter(
    (id) => isLegendary(id, items) && !planned.some((own) => hasItem(own, new Set([id]), items)),
  );
  const legendaries = planned.filter((id) => !isBoots(id, items));
  const mine = [...legendaries.filter(bought), ...extras];
  const pending = legendaries.filter((id) => !bought(id) && !mine.some((have) => excludes(have, id, items)));

  const path = [...mine, ...pending];
  /* The build may have no item for the last places: what I buy still fits there. */
  const late = coreSize > 0 ? latePlaces(build, planned, items) : 0;
  const boots = planned.flatMap((id, index) => (isBoots(id, items) ? [{ id, index }] : []));
  path.splice((late > 0 ? coreSize + late : planned.length) - boots.length);
  for (const { id, index } of boots) path.splice(index, 0, id);

  const core = planned.slice(0, coreSize);
  const ownCore = path.slice(0, coreSize).every((id) => core.includes(id));
  return {
    path: ownCore ? [...core, ...path.slice(coreSize)] : path,
    coreSize,
    latePlaces: late,
    ownCore,
  };
}

// ─── The options of a place ──────────────────────────────────────────────────────────────────────────

export interface SlotOption {
  itemId: ItemId;
  /** The figures of the item in this place; for a situational one, in the whole build. */
  stats: ItemOptionStats | null;
  /** From the build's situational items: the source has no figures for this place. */
  situational: boolean;
}

/**
 * The items players of the build also buy late, to fill the places the source says little about: the best
 * impact first (D-128). Without a list for the build, the champion's.
 */
export function lateItems(build: BuildVariant, stats: readonly ItemStats[], items: Items): ItemOptionStats[] {
  const impact = (id: ItemId) => {
    const found = stats.find((s) => s.itemId === id);
    return found ? trustedImpact(found) : 0;
  };
  const list = build.situational
    ? build.situational
        .filter((s) => s.averageIndex >= LATE_FROM)
        .map(({ itemId, games, wins }) => ({
          itemId,
          games,
          wins,
          pickRate: games / Math.max(1, build.games),
        }))
    : stats.map(({ itemId, games, wins, pickRate = 0 }) => ({ itemId, games, wins, pickRate }));
  return list
    .filter((s) => s.games >= MIN_ITEM_GAMES && s.pickRate >= MIN_ITEM_SHARE && isLegendary(s.itemId, items))
    .sort((a, b) => impact(b.itemId) - impact(a.itemId) || b.games - a.games);
}

/** Whether I can still buy an item: I do not have it, nor a finished one the game does not sell with it. */
export function canBuy(id: ItemId, owned: ReadonlySet<ItemId>, items: Items): boolean {
  return (
    !hasItem(id, owned, items) &&
    ![...owned].some((have) => isLegendary(have, items) && excludes(have, id, items))
  );
}

/** What this game asks of the options (D-139). `before`: the items of the places before this one. */
export interface SlotAdvice {
  /** The need an item answers in this game; null for none. */
  need: (itemId: ItemId, before: readonly ItemId[]) => string | null;
  /** How well it suits this game, to sort the situational items. */
  score: (itemId: ItemId, before: readonly ItemId[]) => number;
  /** The one to recommend instead of the build's `own`; null to stay with it. */
  swap: (own: ItemId, options: readonly ItemId[], before: readonly ItemId[]) => ItemId | null;
}

export interface ItemSlot {
  slot: number;
  /** The first one is the build's own item, when it has one for this place. */
  options: SlotOption[];
  own: ItemId | null;
  /** The one recommended option; null when the place is bought or empty (D-144). */
  pick: ItemId | null;
  /** The items of the places before, as recommended. */
  before: ItemId[];
}

/** The order after taking `pick` in a place: the rest moves back, without what cannot go with it. */
function withPick(path: readonly ItemId[], place: number, pick: ItemId, items: Items): ItemId[] {
  const rest = path.slice(place).filter((id) => id !== pick && !excludes(pick, id, items));
  return [...path.slice(0, place), pick, ...rest].slice(0, Math.max(path.length, place + 1));
}

/**
 * The options of each place after the core: the build's own item, then what players buy there, then
 * situational items up to three. With `advice`, what this game asks for goes ahead, and the item that suits
 * the game best takes the last one if it is not there (D-145). A place already bought shows only what I bought.
 * One option of each place is recommended, and the next places count on it (D-144).
 */
export function slotOptions(
  build: BuildVariant,
  order: ItemOrder,
  late: readonly ItemOptionStats[],
  owned: ReadonlySet<ItemId>,
  items: Items,
  advice: SlotAdvice | null = null,
): ItemSlot[] {
  const { coreSize } = order;
  let path: readonly ItemId[] = order.path;
  if (coreSize === 0) return [];
  const bought = path.filter((id) => hasItem(id, owned, items));
  const available = (id: ItemId) => canBuy(id, owned, items);
  const filled = new Set<ItemId>();

  return Array.from({ length: order.latePlaces }, (_, index) => {
    const slot = index + 4;
    const place = coreSize + index;
    const own = path[place];
    const before = path.slice(0, place);
    const need = (id: ItemId) => advice?.need(id, before) ?? null;
    const askedFirst = (a: ItemId, b: ItemId) => Number(need(b) !== null) - Number(need(a) !== null);
    const score = (id: ItemId) => advice?.score(id, before) ?? 0;
    const known = build.slots.find((s) => s.slot === slot)?.options ?? [];
    const options: SlotOption[] = [];
    if (own !== undefined) {
      /* Moved from another place, the source may only have its figures for the whole build. */
      const moved = late.find((o) => o.itemId === own);
      const stats =
        known.find((o) => o.itemId === own) ??
        (moved ? { itemId: own, games: moved.games, wins: moved.wins } : null);
      options.push({ itemId: own, stats, situational: false });
      if (bought.includes(own)) return { slot, options, own, pick: null, before };
    }
    /* An item of a later place can come sooner; one of an earlier place is bought by then, boots included. */
    const sooner = path.slice(0, place + 1);
    const hasBoots = finishedBoots(owned, items) !== null || before.some((id) => isBoots(id, items));
    const fits = (id: ItemId) =>
      available(id) &&
      !before.some((other) => excludes(other, id, items)) &&
      !(hasBoots && isBoots(id, items));
    options.push(
      ...known
        .filter(({ itemId }) => !sooner.includes(itemId) && fits(itemId))
        .sort((a, b) => askedFirst(a.itemId, b.itemId) || b.games - a.games)
        .map((stats) => ({ itemId: stats.itemId, stats, situational: false }))
        .slice(0, OPTIONS_PER_SLOT - options.length),
    );
    const spare = late
      .filter(
        ({ itemId }) =>
          !path.includes(itemId) &&
          !options.some((o) => o.itemId === itemId) &&
          available(itemId) &&
          !path.some((id) => excludes(id, itemId, items)),
      )
      /* One not offered in another place yet, for variety. */
      .sort(
        (a, b) =>
          askedFirst(a.itemId, b.itemId) ||
          Number(filled.has(a.itemId)) - Number(filled.has(b.itemId)) ||
          score(b.itemId) - score(a.itemId),
      );
    /* The one that suits this game best always shows, even when few players buy it in this place. */
    const suits = known
      .map((o) => o.itemId)
      .filter((id) => !options.some((o) => o.itemId === id) && !sooner.includes(id) && fits(id))
      .concat(spare.map((o) => o.itemId))
      .filter((id) => need(id) !== null)
      .sort((a, b) => score(b) - score(a))[0];
    const shown = options.filter((o) => need(o.itemId) !== null).map((o) => score(o.itemId));
    const missing = suits !== undefined && score(suits) > Math.max(-Infinity, ...shown);
    const answer = missing ? spare.find(({ itemId }) => itemId === suits) : undefined;
    if (missing && options.length === OPTIONS_PER_SLOT) options.pop();
    const placed = missing && !answer ? known.find(({ itemId }) => itemId === suits) : undefined;
    if (placed) options.push({ itemId: placed.itemId, stats: placed, situational: false });
    const ordered = answer ? [answer, ...spare.filter((stats) => stats !== answer)] : spare;
    for (const stats of ordered.slice(0, OPTIONS_PER_SLOT - options.length)) {
      filled.add(stats.itemId);
      options.push({ itemId: stats.itemId, stats, situational: true });
    }
    const ids = options.map((o) => o.itemId);
    /* Without an item of the build for this place, the best of the options. */
    const best = advice ? [...ids].sort((a, b) => score(b) - score(a))[0] : ids[0];
    const pick = (own === undefined ? undefined : advice?.swap(own, ids, before)) ?? own ?? best ?? null;
    if (pick !== null && pick !== own) path = withPick(path, place, pick, items);
    return { slot, options, own: own ?? null, pick, before };
  });
}
