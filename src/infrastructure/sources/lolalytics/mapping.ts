import type {
  BuildVariant,
  ChampionId,
  ChampionStats,
  Counts,
  ItemId,
  ItemOptionStats,
  ItemSetStats,
  ItemSlotStats,
  MatchupStats,
  Role,
  RoleRates,
  RuneOptionStats,
  SynergyStats,
} from '../../../core/domain/types';
import { ROLES } from '../../../core/domain/types';
import { SourceFormatError } from '../common/errors';
import { LANE, RUNE_STYLE_BY_INDEX } from './params';
import type {
  BuildTeamResponse,
  CounterResponse,
  ItemsetResponse,
  ListResponse,
  RuneResponse,
} from './schemas';

/** From lolalytics' response to domain types: pure, no I/O. Counts only (D-009): no rate is kept. */

const SOURCE = 'lolalytics';

/** wins from a win rate in percent; lolalytics gives two decimals, so the rounding is below one game. */
export const winsOf = (games: number, winRatePercent: number): number =>
  Math.round((games * winRatePercent) / 100);

/** The bias `c_s` of the source's win rates, in points: its average win rate minus 50 (≈ 2.2 in Diamond+). */
export const calibrationOf = (avgWr: number): number => Math.round((avgWr - 50) * 100) / 100;

const formatError = (message: string) => new SourceFormatError(SOURCE, message, undefined);

// ─── Matchups (ep=counter) ───────────────────────────────────────────────────────────────────────────

export interface MatchupMapping {
  rows: MatchupStats[];
  baseOf: Record<ChampionId, Counts>;
  subject: ChampionStats;
  calibration: number;
}

export function mapMatchups(
  response: CounterResponse,
  query: { championId: ChampionId; role: Role; opponentRole: Role },
): MatchupMapping {
  const { stats } = response;
  if (stats.lane !== LANE[query.role] || stats.vsLane !== LANE[query.opponentRole]) {
    throw formatError(`Answered for ${stats.lane} vs ${stats.vsLane}, asked for the other lanes`);
  }

  const rows: MatchupStats[] = [];
  const baseOf: Record<ChampionId, Counts> = {};
  for (const row of response.counters) {
    if (row.n === 0) continue;
    rows.push({
      championId: query.championId,
      role: query.role,
      opponentId: row.cid,
      opponentRole: query.opponentRole,
      games: row.n,
      wins: winsOf(row.n, row.vsWr),
    });
    // `allWr` is role-specific: it is `100 − the opponent's win rate in the lane it plays against us` (it
    // adds up to 100 with `ep=list`'s `wr` of that lane). The answer has no sample for that figure, so the
    // matchup's games stand in for it; the domain only uses it as a weight.
    baseOf[row.cid] = { games: row.n, wins: winsOf(row.n, 100 - row.allWr) };
  }

  // `analysed` counts players: ten per game. The role's games are therefore an estimate (±0.5%), good as a
  // weight; the win rate is exact.
  const games = Math.round((stats.analysed / 10) * (stats.pr / 100));
  const subject: ChampionStats = {
    championId: query.championId,
    role: query.role,
    games,
    wins: winsOf(games, stats.wr),
    banRate: stats.br / 100,
  };
  return { rows, baseOf, subject, calibration: calibrationOf(stats.avgWr) };
}

// ─── Synergies (ep=build-team) ───────────────────────────────────────────────────────────────────────

export function mapSynergies(
  response: BuildTeamResponse,
  query: { championId: ChampionId; role: Role; allyRole: Role },
): SynergyStats[] {
  const rows: SynergyStats[] = [];
  for (const [allyId, wr, , , , games] of response.team[LANE[query.allyRole]] ?? []) {
    if (games === 0) continue;
    rows.push({
      championId: query.championId,
      role: query.role,
      allyId,
      allyRole: query.allyRole,
      games,
      wins: winsOf(games, wr),
    });
  }
  return rows;
}

// ─── Tier list (ep=list) ─────────────────────────────────────────────────────────────────────────────

/** Every champion of the lane with its counts; the most played first. */
export function mapTierList(response: ListResponse, role: Role): ChampionStats[] {
  const entries = Object.entries(response.cid).filter(([, row]) => row.games > 0);
  const total = entries.reduce((sum, [, row]) => sum + row.games, 0);
  return entries
    .map(([id, row]): ChampionStats => ({
      championId: Number(id),
      role,
      games: row.games,
      wins: winsOf(row.games, row.wr),
      // Share of the lane's games, so the shares of a role add up to 1.
      pickRate: row.games / total,
      banRate: row.br / 100,
    }))
    .sort((a, b) => b.games - a.games || a.championId - b.championId);
}

/** The base stats of every champion in the lane, for `baseOf`. */
export function baseStatsOf(response: ListResponse): Record<ChampionId, Counts> {
  const base: Record<ChampionId, Counts> = {};
  for (const [id, row] of Object.entries(response.cid)) {
    if (row.games > 0) base[Number(id)] = { games: row.games, wins: winsOf(row.games, row.wr) };
  }
  return base;
}

/** One champion's stats in the lane of a list, or undefined when it is not there. */
export function subjectFromList(
  response: ListResponse,
  championId: ChampionId,
  role: Role,
): ChampionStats | undefined {
  const row = response.cid[String(championId)];
  if (!row || row.games === 0) return undefined;
  return {
    championId,
    role,
    games: row.games,
    wins: winsOf(row.games, row.wr),
    banRate: row.br / 100,
  };
}

// ─── Role rates (ep=list of each lane) ───────────────────────────────────────────────────────────────

/**
 * How often each champion plays each role, from `pctLane` of the five lane lists, scaled so the shares add up
 * to 1 (D-025). A champion that a list leaves out has no games there worth counting.
 */
export function mapRoleRates(lists: Record<Role, ListResponse>): RoleRates[] {
  const ids = new Set<number>();
  for (const role of ROLES) for (const id of Object.keys(lists[role].cid)) ids.add(Number(id));

  const rates: RoleRates[] = [];
  for (const championId of [...ids].sort((a, b) => a - b)) {
    const share = Object.fromEntries(
      ROLES.map((role) => [role, Math.max(0, lists[role].cid[String(championId)]?.pctLane ?? 0)]),
    ) as Record<Role, number>;
    const total = ROLES.reduce((sum, role) => sum + share[role], 0);
    if (total <= 0) continue;
    rates.push({
      championId,
      rates: Object.fromEntries(ROLES.map((role) => [role, share[role] / total])) as Record<Role, number>,
    });
  }
  return rates;
}

// ─── Build (ep=rune and ep=build-itemset): the single fallback variant ───────────────────────────────

export const FALLBACK_VARIANT_KEY = 'lolalytics';
const CORE_ALTERNATIVES = 3;
const OPTIONS_PER_SLOT = 5;

export function mapBuildVariant(
  rune: RuneResponse,
  itemset: ItemsetResponse,
  query: { championId: ChampionId; role: Role },
): BuildVariant {
  const page = rune.summary.runes.pick;
  const primaryStyleId = RUNE_STYLE_BY_INDEX[page.page.pri];
  const subStyleId = RUNE_STYLE_BY_INDEX[page.page.sec];
  if (primaryStyleId === undefined || subStyleId === undefined) {
    throw formatError(`Unknown rune path index ${page.page.pri}/${page.page.sec}`);
  }

  const { core, slots } = mapItems(itemset);
  const games = rune.header.n;
  return {
    key: FALLBACK_VARIANT_KEY,
    source: 'lolalytics',
    championId: query.championId,
    role: query.role,
    // lolalytics names no builds (README of the fixtures, D-055).
    name: null,
    // The page of the most picked runes; `n` of the header is every game in the lane.
    games,
    wins: winsOf(games, page.wr),
    runes: { primaryStyleId, subStyleId, runeIds: [...page.set.pri, ...page.set.sec, ...page.set.mod] },
    runeOptions: mapRuneOptions(rune),
    // Not in these endpoints.
    spells: [],
    skillOrders: [],
    startingItems: [],
    core,
    slots,
    byGameLength: null,
  };
}

/**
 * Every rune that `ep=rune` lists (the most picked and the best of each slot); partial by nature. The lists
 * follow the page's order, so a rune's figures as a secondary never mix with its figures as a primary.
 */
function mapRuneOptions(rune: RuneResponse): RuneOptionStats[] {
  const options = new Map<string, RuneOptionStats>();
  const add = (
    [runeId, wr, pickRate, games]: RuneResponse['summary']['pick']['pri'][number],
    slot: number,
  ) => {
    const key = `${slot}:${runeId}`;
    const known = options.get(key);
    if (known && known.games >= games) return;
    options.set(key, { runeId, slot, games, wins: winsOf(games, wr), pickRate: pickRate / 100 });
  };
  for (const group of [rune.summary.pick, rune.summary.win]) {
    group.pri.forEach((stat, index) => add(stat, index));
    // One slot for both secondary picks: each figure already covers the rune in either of them.
    group.sec.forEach((stat) => add(stat, 4));
    group.mod.forEach((stat, index) => add(stat, 6 + index));
  }
  return [...options.values()].sort((a, b) => b.games - a.games || a.runeId - b.runeId);
}

type ItemPath = [string, number, number];

const itemsOf = (path: string): ItemId[] => path.split('_').map(Number);

/**
 * The core is the most played ways to buy the first three items. Each later slot lists what players buy
 * next after the most played path so far, so the chain reads like the build tab: 4th, 5th and 6th item.
 */
function mapItems(itemset: ItemsetResponse): { core: ItemSetStats[]; slots: ItemSlotStats[] } {
  const { itemBootSet3, itemBootSet4, itemBootSet5, itemBootSet6 } = itemset.itemSets;
  const corePaths = itemBootSet3.filter(([path]) => itemsOf(path).length === 3).sort((a, b) => b[1] - a[1]);
  const best = corePaths[0];
  if (!best) return { core: [], slots: [] };

  const coreTotal = corePaths.reduce((sum, [, games]) => sum + games, 0);
  const core = corePaths.slice(0, CORE_ALTERNATIVES).map(([path, games, wins]): ItemSetStats => ({
    items: itemsOf(path),
    games,
    wins,
    pickRate: games / coreTotal,
  }));

  const slots: ItemSlotStats[] = [];
  let prefix = itemsOf(best[0]);
  const sets: [4 | 5 | 6, ItemPath[]][] = [
    [4, itemBootSet4],
    [5, itemBootSet5],
    [6, itemBootSet6],
  ];
  for (const [slot, paths] of sets) {
    const byItem = new Map<ItemId, Counts>();
    let total = 0;
    for (const [path, games, wins] of paths) {
      const items = itemsOf(path);
      if (items.length !== slot || !prefix.every((item, index) => items[index] === item)) continue;
      const item = items[slot - 1];
      if (item === undefined) continue;
      const known = byItem.get(item) ?? { games: 0, wins: 0 };
      byItem.set(item, { games: known.games + games, wins: known.wins + wins });
      total += games;
    }
    const options = [...byItem.entries()]
      .map(([itemId, counts]): ItemOptionStats => ({ itemId, ...counts, pickRate: counts.games / total }))
      .sort((a, b) => b.games - a.games || a.itemId - b.itemId)
      .slice(0, OPTIONS_PER_SLOT);
    const top = options[0];
    if (!top) break;
    slots.push({ slot, options });
    prefix = [...prefix, top.itemId];
  }
  return { core, slots };
}
