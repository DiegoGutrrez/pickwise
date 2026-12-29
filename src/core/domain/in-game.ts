/*
 * The figures of the in-game view (in-game-design.md): gold from items (D-026), what I have bought of a
 * build and the next objectives.
 */
import type { LiveEvent, LiveGame, LiveItem, LivePlayer, LiveTeam } from './live';
import { SUPPORT_ITEM_IDS } from './personal';
import type { ItemId, ItemInfo, Role } from './types';
import { ROLES } from './types';

type Items = ReadonlyMap<ItemId, ItemInfo>;

/** The value of what a player carries: an estimate of the gold earned (D-026). */
export function itemsGold(owned: readonly LiveItem[], items: Items): number {
  return owned.reduce((sum, { itemId, count }) => sum + (items.get(itemId)?.gold.total ?? 0) * count, 0);
}

export interface LaneGold {
  role: Role;
  mine: LivePlayer | null;
  theirs: LivePlayer | null;
  mineGold: number;
  theirGold: number;
}

export function myPlayer(game: LiveGame): LivePlayer | null {
  return game.players.find((player) => player.isMe) ?? null;
}

/** My bot lane partner: the ADC, or the support when I am the ADC. */
export function myPartner(game: LiveGame): LivePlayer | null {
  const me = myPlayer(game);
  if (!me) return null;
  const role: Role = me.role === 'BOTTOM' ? 'UTILITY' : 'BOTTOM';
  return game.players.find((p) => p.team === me.team && !p.isMe && p.role === role) ?? null;
}

/** One row per position, my team against theirs. Players without a position fill the free rows in order. */
export function laneGold(game: LiveGame, items: Items): LaneGold[] {
  const myTeam = myPlayer(game)?.team ?? 'ORDER';
  const seat = (team: readonly LivePlayer[]): (LivePlayer | null)[] => {
    const rows: (LivePlayer | null)[] = ROLES.map((role) => team.find((p) => p.role === role) ?? null);
    const rest = team.filter((p) => !rows.includes(p));
    return rows.map((row) => row ?? rest.shift() ?? null);
  };
  const mine = seat(game.players.filter((p) => p.team === myTeam));
  const theirs = seat(game.players.filter((p) => p.team !== myTeam));
  return ROLES.map((role, index) => {
    const a = mine[index] ?? null;
    const b = theirs[index] ?? null;
    return {
      role,
      mine: a,
      theirs: b,
      mineGold: a ? itemsGold(a.items, items) : 0,
      theirGold: b ? itemsGold(b.items, items) : 0,
    };
  });
}

export function teamGoldDifference(game: LiveGame, items: Items): number {
  return laneGold(game, items).reduce((sum, lane) => sum + lane.mineGold - lane.theirGold, 0);
}

// ─── What I have bought ──────────────────────────────────────────────────────────────────────────────

/** What the Tear items turn into by themselves; Data Dragon does not link them. */
const EVOLVES_INTO: ReadonlyMap<ItemId, ItemId> = new Map([
  [3003, 3040], // Archangel's Staff → Seraph's Embrace
  [3004, 3042], // Manamune → Muramana
  [3119, 3121], // Winter's Approach → Fimbulwinter
]);

/** An item counts as bought when I carry it or something it builds into. The support line counts as one. */
export function hasItem(itemId: ItemId, owned: ReadonlySet<ItemId>, items: Items): boolean {
  if (owned.has(itemId)) return true;
  const evolved = EVOLVES_INTO.get(itemId);
  if (evolved !== undefined && owned.has(evolved)) return true;
  if (SUPPORT_ITEM_IDS.includes(itemId)) return SUPPORT_ITEM_IDS.some((id) => owned.has(id));
  return (items.get(itemId)?.into ?? []).some((next) => hasItem(next, owned, items));
}

/** Boots that need no other pair: any but the basic ones. */
export function finishedBoots(owned: ReadonlySet<ItemId>, items: Items): ItemId | null {
  const mine = [...owned].find((id) => {
    const info = items.get(id);
    return info !== undefined && info.tags.includes('Boots') && info.from.length > 0;
  });
  return mine ?? null;
}

/** The build with the boots I bought in place of its own: nobody buys a second pair. */
export function withMyBoots(build: readonly ItemId[], owned: ReadonlySet<ItemId>, items: Items): ItemId[] {
  const mine = finishedBoots(owned, items);
  if (mine === null) return [...build];
  return build.map((id) => (items.get(id)?.tags.includes('Boots') && !hasItem(id, owned, items) ? mine : id));
}

/** The gold still needed to buy `wanted`, counting the components already in the inventory once. */
export function goldToFinish(wanted: readonly ItemId[], owned: readonly LiveItem[], items: Items): number {
  const stock = new Map<ItemId, number>();
  for (const { itemId, count } of owned) stock.set(itemId, (stock.get(itemId) ?? 0) + count);
  const have = new Set(stock.keys());
  const price = (itemId: ItemId): number => {
    const info = items.get(itemId);
    if (!info) return 0;
    let cost = info.gold.total;
    for (const part of info.from) {
      const count = stock.get(part) ?? 0;
      const partCost = items.get(part)?.gold.total ?? 0;
      if (count > 0) {
        stock.set(part, count - 1);
        cost -= partCost;
      } else cost -= partCost - price(part);
    }
    return Math.max(0, cost);
  };
  return wanted.filter((id) => !hasItem(id, have, items)).reduce((sum, id) => sum + price(id), 0);
}

// ─── Objectives ──────────────────────────────────────────────────────────────────────────────────────

/**
 * 🧪 Spawn and respawn times in seconds, season 2026, from community sources: check them when a patch
 * changes the map.
 */
export const OBJECTIVE_TIMES = {
  dragon: { first: 300, respawn: 300 },
  elder: { respawn: 360, afterDragons: 4 },
  /** One group of three for the whole game (D-157). */
  grubs: { first: 480, gone: 885, group: 3 },
  herald: { first: 900, gone: 1185 },
  baron: { first: 1200, respawn: 360 },
} as const;

/** The modes these times are for: the others have no such monsters, or at other times (D-157). */
const TIMED_MODES: readonly string[] = ['CLASSIC', 'PRACTICETOOL'];

export function hasObjectiveTimes(game: LiveGame): boolean {
  return game.mode === undefined || TIMED_MODES.includes(game.mode);
}

export type ObjectiveKind = 'dragon' | 'elder' | 'baron' | 'grubs' | 'herald';

export interface NextObjective {
  kind: ObjectiveKind;
  /** Seconds until it spawns; 0 when it is up. */
  inS: number;
}

/** The next dragon, Baron, Voidgrubs and Herald, in that order. The last two drop out once taken or gone. */
export function nextObjectives(events: readonly LiveEvent[], gameTimeS: number): NextObjective[] {
  const of = (...kinds: LiveEvent['kind'][]) => events.filter((e) => kinds.includes(e.kind));
  const last = (list: readonly LiveEvent[]) =>
    list.reduce<number | null>((max, e) => Math.max(max ?? 0, e.timeS), null);
  const until = (at: number) => Math.max(0, Math.round(at - gameTimeS));

  const dragons = of('dragon');
  const taken = (team: LiveTeam) => dragons.filter((e) => e.team === team).length;
  const elder = Math.max(taken('ORDER'), taken('CHAOS')) >= OBJECTIVE_TIMES.elder.afterDragons;
  const lastDrake = last(of('dragon', 'elder'));
  const out: NextObjective[] = [
    {
      kind: elder ? 'elder' : 'dragon',
      inS: until(
        lastDrake === null
          ? OBJECTIVE_TIMES.dragon.first
          : lastDrake + (elder ? OBJECTIVE_TIMES.elder.respawn : OBJECTIVE_TIMES.dragon.respawn),
      ),
    },
  ];
  const lastBaron = last(of('baron'));
  out.push({
    kind: 'baron',
    inS: until(lastBaron === null ? OBJECTIVE_TIMES.baron.first : lastBaron + OBJECTIVE_TIMES.baron.respawn),
  });
  if (of('grubs').length < OBJECTIVE_TIMES.grubs.group && gameTimeS < OBJECTIVE_TIMES.grubs.gone) {
    out.push({ kind: 'grubs', inS: until(OBJECTIVE_TIMES.grubs.first) });
  }
  if (of('herald').length === 0 && gameTimeS < OBJECTIVE_TIMES.herald.gone) {
    out.push({ kind: 'herald', inS: until(OBJECTIVE_TIMES.herald.first) });
  }
  return out;
}
