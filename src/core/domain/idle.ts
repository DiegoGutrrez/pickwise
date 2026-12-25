/**
 * Rules of the idle view (ui-window.md, idle): the ranked ladder as one scale, what my stored games add up
 * to, and the patch trends. Pure: no I/O, no imports outside the domain.
 */
import {
  countsForRecord,
  rankedQueue,
  RECORD_MIN_DURATION_S,
  RECORD_QUEUE_IDS,
  SUPPORT_ITEM_IDS,
} from './personal';
import type {
  ChampionId,
  Division,
  GameParticipant,
  MergedStat,
  Rank,
  RankedQueue,
  RankSnapshot,
  RankedTier,
  Role,
  SourceId,
  StoredGame,
  StoredGameSummary,
  TeamObjectives,
} from './types';

// ─── What the view is about ──────────────────────────────────────────────────────────────────────────

/** The game modes the view can be about (D-137), in the order they are listed. */
export const GAME_MODES = ['solo', 'flex', 'draft', 'swift', 'all'] as const;
export type GameMode = (typeof GAME_MODES)[number];

/** Quickplay (490) is what Swiftplay was before: one mode. */
const MODE_QUEUE_IDS: Record<GameMode, readonly number[]> = {
  solo: [420],
  flex: [440],
  draft: [400],
  swift: [480, 490],
  all: RECORD_QUEUE_IDS,
};

/** The mode of a queue, never `all`; null for one that does not count (D-085). */
export const modeOfQueue = (queueId: number): Exclude<GameMode, 'all'> | null =>
  (['solo', 'flex', 'draft', 'swift'] as const).find((mode) => MODE_QUEUE_IDS[mode].includes(queueId)) ??
  null;

/** A position, or every one of them. */
export type RoleChoice = Role | 'ALL';

/** The games a block is about. */
export interface Scope {
  mode: GameMode;
  role: RoleChoice;
}

/** Whether a stored game counts (D-085) and is of that mode and position. */
export const inScope = (
  game: Pick<StoredGame, 'queueId' | 'durationS' | 'role'>,
  { mode, role }: Scope,
): boolean =>
  game.durationS >= RECORD_MIN_DURATION_S &&
  MODE_QUEUE_IDS[mode].includes(game.queueId) &&
  (role === 'ALL' || game.role === role);

// ─── The ranked ladder ───────────────────────────────────────────────────────────────────────────────

const DIVIDED_TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'] as const;
const DIVISIONS: readonly Division[] = ['IV', 'III', 'II', 'I'];
const DIVISION_LP = 100;
const TIER_LP = DIVISIONS.length * DIVISION_LP;
/** Where Master starts: Master, Grandmaster and Challenger are one scale of LP above it. */
export const APEX_FLOOR = DIVIDED_TIERS.length * TIER_LP;

/** A rank as one number: 100 points per division, Master and above continue. Null when unranked. */
export function ladderValue(rank: Rank): number | null {
  if (rank.tier === 'UNRANKED') return null;
  const tier = (DIVIDED_TIERS as readonly RankedTier[]).indexOf(rank.tier);
  if (tier < 0) return APEX_FLOOR + rank.lp;
  if (rank.division === null) return null;
  return tier * TIER_LP + DIVISIONS.indexOf(rank.division) * DIVISION_LP + rank.lp;
}

export interface LadderStep {
  /** The ladder value where the division starts. */
  floor: number;
  tier: RankedTier;
  division: Division | null;
}

/** The division that starts at or below a ladder value. */
export function ladderStep(value: number): LadderStep {
  if (value >= APEX_FLOOR) return { floor: APEX_FLOOR, tier: 'MASTER', division: null };
  const index = Math.max(0, Math.floor(value / DIVISION_LP));
  return {
    floor: index * DIVISION_LP,
    tier: DIVIDED_TIERS[Math.floor(index / DIVISIONS.length)] as RankedTier,
    division: DIVISIONS[index % DIVISIONS.length] as Division,
  };
}

/** The division floors strictly between two ladder values, up to Master. */
export function ladderLines(low: number, high: number): LadderStep[] {
  const lines: LadderStep[] = [];
  const first = Math.max(1, Math.floor(low / DIVISION_LP) + 1) * DIVISION_LP;
  for (let value = first; value < high && value <= APEX_FLOOR; value += DIVISION_LP) {
    lines.push(ladderStep(value));
  }
  return lines;
}

/** Whether two ranks are the same point of the ladder. */
export const samePlace = (a: Rank, b: Rank): boolean =>
  a.tier === b.tier && a.division === b.division && a.lp === b.lp;

// ─── LP per game ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The LP each ranked game changed, where it is known: this game and the game before it in the same queue
 * both have my rank after them. `games` in any order.
 */
export function lpChanges(games: readonly StoredGameSummary[]): Map<number, number> {
  const changes = new Map<number, number>();
  const previous: Record<RankedQueue, number | null> = { solo: null, flex: null };
  for (const game of oldestFirst(games)) {
    const queue = rankedQueue(game.queueId);
    if (!queue) continue;
    const value = game.rankAfter ? ladderValue(game.rankAfter) : null;
    const before = previous[queue];
    if (value !== null && before !== null) changes.set(game.gameId, value - before);
    previous[queue] = value;
  }
  return changes;
}

export interface LpPoint {
  /** The game it is the rank after; these three are null for a rank seen outside a known game. */
  gameId: number | null;
  championId: ChampionId | null;
  win: boolean | null;
  at: string;
  /** `ladderValue` of the rank. */
  value: number;
  rank: Rank;
  change: number | null;
}

export const CHART_POINTS = 30;

/**
 * My LP in a ranked queue over time, oldest first: my rank after each game where it is known, and every other change
 * of it that was seen (games played with the app closed, D-103).
 */
export function lpSeries(
  queue: RankedQueue,
  games: readonly StoredGameSummary[],
  history: readonly RankSnapshot[] = [],
  limit = CHART_POINTS,
): LpPoint[] {
  const changes = lpChanges(games);
  const found: LpPoint[] = [];
  for (const game of oldestFirst(games)) {
    if (rankedQueue(game.queueId) !== queue || !game.rankAfter) continue;
    const value = ladderValue(game.rankAfter);
    if (value === null) continue;
    found.push({
      gameId: game.gameId,
      championId: game.championId,
      win: game.win,
      at: game.playedAt,
      value,
      rank: game.rankAfter,
      change: changes.get(game.gameId) ?? null,
    });
  }
  for (const { rank, at } of history) {
    const value = ladderValue(rank);
    if (value !== null)
      found.push({ gameId: null, championId: null, win: null, at, value, rank, change: null });
  }
  const points: LpPoint[] = [];
  for (const point of found.sort((a, b) => a.at.localeCompare(b.at))) {
    // A snapshot that repeats the point before it says nothing new.
    if (point.gameId === null && points.at(-1)?.value === point.value) continue;
    points.push(point);
  }
  return points.slice(-limit);
}

function oldestFirst<T extends StoredGameSummary>(games: readonly T[]): T[] {
  return [...games].sort((a, b) => a.playedAt.localeCompare(b.playedAt) || a.gameId - b.gameId);
}

// ─── Totals by role ──────────────────────────────────────────────────────────────────────────────────

const ROLE_ORDER: readonly Role[] = ['UTILITY', 'BOTTOM', 'MIDDLE', 'JUNGLE', 'TOP'];

/** The position I played most among the games that count (D-085); a tie goes to support, then ADC. */
export function mainRole(games: readonly StoredGameSummary[]): Role | null {
  let found: Role | null = null;
  let most = 0;
  for (const role of ROLE_ORDER) {
    const count = games.filter((game) => countsForRecord(game, role)).length;
    if (count > most) [found, most] = [role, count];
  }
  return found;
}

/** The position the idle view is about while no game says which I play (D-114). */
export const DEFAULT_ROLE: Role = 'UTILITY';

const POSITION_ORDER: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

export interface Total {
  games: number;
  wins: number;
}

/** My games and wins in a mode and position. */
export function scopeTotal(games: readonly StoredGameSummary[], scope: Scope): Total {
  const counted = games.filter((game) => inScope(game, scope));
  return { games: counted.length, wins: counted.filter((game) => game.win).length };
}

/** The totals of each position in a mode, in the game's order. */
export function positionTotals(
  games: readonly StoredGameSummary[],
  mode: GameMode,
): ({ role: Role } & Total)[] {
  return POSITION_ORDER.map((role) => ({ role, ...scopeTotal(games, { mode, role }) }));
}

export interface ChampionTotal {
  championId: ChampionId;
  games: number;
  wins: number;
}

/** My champions in a mode and position, most played first. */
export function championTotals(games: readonly StoredGameSummary[], scope: Scope): ChampionTotal[] {
  return totalsBy(
    games.filter((game) => inScope(game, scope)),
    (game) => game.championId,
  ).sort((a, b) => b.games - a.games || b.wins - a.wins || a.championId - b.championId);
}

export const MATCHUP_MIN_GAMES = 4;
const MATCHUPS_SHOWN = 3;

export interface MatchupTotal {
  championId: ChampionId;
  wins: number;
  losses: number;
}

/**
 * The enemy champions I do best and worst against in a mode and position, among those with enough games. No champion is
 * in both lists: with fewer than six, the best half goes to *best*.
 */
export function matchupTotals(
  games: readonly StoredGameSummary[],
  scope: Scope,
  minGames = MATCHUP_MIN_GAMES,
): { best: MatchupTotal[]; worst: MatchupTotal[] } {
  const ordered = totalsBy(
    games.filter((game) => inScope(game, scope)),
    (game) => game.laneOpponentId,
  )
    .filter((total) => total.games >= minGames)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games || a.championId - b.championId)
    .map(({ championId, games: played, wins }) => ({ championId, wins, losses: played - wins }));
  const bestCount = Math.min(MATCHUPS_SHOWN, Math.ceil(ordered.length / 2));
  return {
    best: ordered.slice(0, bestCount),
    worst: ordered.slice(bestCount).reverse().slice(0, MATCHUPS_SHOWN),
  };
}

function totalsBy(
  games: readonly StoredGameSummary[],
  championOf: (game: StoredGameSummary) => ChampionId | null,
): ChampionTotal[] {
  const totals = new Map<ChampionId, ChampionTotal>();
  for (const game of games) {
    const championId = championOf(game);
    if (championId === null) continue;
    const total = totals.get(championId) ?? { championId, games: 0, wins: 0 };
    total.games++;
    if (game.win) total.wins++;
    totals.set(championId, total);
  }
  return [...totals.values()];
}

// ─── One game ────────────────────────────────────────────────────────────────────────────────────────

export function myParticipant(game: StoredGame): GameParticipant | null {
  const { participants, myParticipantId } = game.detail;
  return participants.find((p) => p.participantId === myParticipantId) ?? null;
}

/**
 * My lane partner: for a support the only ally the client calls `BOTTOM` without a support item, for an ADC
 * the only ally with a support item or called `UTILITY`. Null when it is not clear, or in another role.
 */
export function lanePartner(game: StoredGame): ChampionId | null {
  const me = myParticipant(game);
  if (!me || (game.role !== 'UTILITY' && game.role !== 'BOTTOM')) return null;
  const allies = game.detail.participants.filter(
    (p) => p.teamId === me.teamId && p.participantId !== me.participantId,
  );
  const holdsSupportItem = (p: GameParticipant): boolean =>
    p.items.some((item) => SUPPORT_ITEM_IDS.includes(item));
  const found = allies.filter((p) =>
    game.role === 'UTILITY'
      ? p.role === 'BOTTOM' && !holdsSupportItem(p)
      : holdsSupportItem(p) || p.role === 'UTILITY',
  );
  return found.length === 1 ? (found[0]?.championId ?? null) : null;
}

/** (kills + assists) / deaths, with no deaths counted as one. */
export const kdaRatio = (p: Pick<GameParticipant, 'kills' | 'deaths' | 'assists'>): number =>
  (p.kills + p.assists) / Math.max(1, p.deaths);

// ─── My stats (the strip of five) ────────────────────────────────────────────────────────────────────

export const STAT_KEYS = [
  'visionPerMin',
  'controlWards',
  'killParticipation',
  'deaths',
  'wardsCleared',
  'csPerMin',
  'damageShare',
  'goldPerMin',
  'dragonShare',
  'grubHeraldShare',
  'turretDamage',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

/** Only what a stored game detail can give. */
export const ROLE_STATS: Record<RoleChoice, readonly StatKey[]> = {
  UTILITY: ['visionPerMin', 'controlWards', 'killParticipation', 'deaths', 'wardsCleared'],
  BOTTOM: ['csPerMin', 'damageShare', 'goldPerMin', 'killParticipation', 'deaths'],
  MIDDLE: ['csPerMin', 'damageShare', 'deaths'],
  TOP: ['csPerMin', 'turretDamage', 'deaths'],
  JUNGLE: ['killParticipation', 'dragonShare', 'grubHeraldShare', 'visionPerMin', 'deaths'],
  // Only what means the same in every position.
  ALL: ['killParticipation', 'deaths', 'damageShare', 'goldPerMin', 'visionPerMin'],
};

export const STAT_GAMES = 20;
/** My earlier games needed before a comparison says anything. */
export const STAT_MIN_EARLIER = 20;
/** Earlier games beyond this are not read: each one is a whole game detail. */
export const STAT_MAX_EARLIER = 80;

export interface RoleStats {
  role: RoleChoice;
  games: number;
  /** How many earlier games `previous` is from; null without a comparison. */
  earlierGames: number | null;
  stats: { key: StatKey; value: number; previous: number | null }[];
}

/** My last 20 counted games in a mode and position, against my earlier ones when there are at least 20 of them. */
export function roleStats(games: readonly StoredGame[], scope: Scope): RoleStats | null {
  const { role } = scope;
  const counted = oldestFirst(games.filter((game) => inScope(game, scope) && myParticipant(game)))
    .reverse()
    .slice(0, STAT_GAMES + STAT_MAX_EARLIER);
  if (counted.length === 0) return null;
  const last = counted.slice(0, STAT_GAMES);
  const earlier = counted.slice(STAT_GAMES);
  const compare = earlier.length >= STAT_MIN_EARLIER;
  return {
    role,
    games: last.length,
    earlierGames: compare ? earlier.length : null,
    stats: ROLE_STATS[role].flatMap((key) => {
      const value = statValue(last, key);
      if (value === null) return [];
      return [{ key, value, previous: compare ? statValue(earlier, key) : null }];
    }),
  };
}

export type RowStatKey = 'vision' | 'killParticipation' | 'csPerMin';

/** The figure a recent game shows beside its KDA, by position (D-118). */
export const ROW_STAT: Record<RoleChoice, RowStatKey> = {
  UTILITY: 'vision',
  JUNGLE: 'killParticipation',
  TOP: 'csPerMin',
  MIDDLE: 'csPerMin',
  BOTTOM: 'csPerMin',
  ALL: 'killParticipation',
};

/** That figure over some games; null when they cannot give it. */
export function rowStat(games: readonly StoredGame[], key: RowStatKey): number | null {
  if (key !== 'vision') return statValue(games, key);
  const scores = games.flatMap((game) => myParticipant(game)?.visionScore ?? []);
  return scores.length > 0 ? scores.reduce((total, score) => total + score, 0) / scores.length : null;
}

function statValue(games: readonly StoredGame[], key: StatKey): number | null {
  let top = 0;
  let bottom = 0;
  for (const game of games) {
    const me = myParticipant(game) as GameParticipant;
    const team = game.detail.participants.filter((p) => p.teamId === me.teamId);
    const sum = (read: (p: GameParticipant) => number): number => team.reduce((t, p) => t + read(p), 0);
    const minutes = game.durationS / 60;
    /** My team's part of what both teams took, in percent; nothing for a game without that data. */
    const teamShare = (read: (t: TeamObjectives) => number): [number, number] => {
      const teams = game.detail.teams ?? [];
      const total = teams.reduce((all, t) => all + read(t), 0);
      const mine = teams.find((t) => t.teamId === me.teamId);
      return mine ? [100 * read(mine), total] : [0, 0];
    };
    const [amount, per]: [number, number] = {
      visionPerMin: (): [number, number] => [me.visionScore, minutes],
      controlWards: (): [number, number] => [me.controlWardsBought, 1],
      wardsCleared: (): [number, number] => [me.wardsKilled, 1],
      deaths: (): [number, number] => [me.deaths, 1],
      csPerMin: (): [number, number] => [me.creepScore, minutes],
      goldPerMin: (): [number, number] => [me.goldEarned, minutes],
      killParticipation: (): [number, number] => [100 * (me.kills + me.assists), sum((p) => p.kills)],
      damageShare: (): [number, number] => [100 * me.damageToChampions, sum((p) => p.damageToChampions)],
      dragonShare: (): [number, number] => teamShare((t) => t.dragons),
      grubHeraldShare: (): [number, number] => teamShare((t) => t.voidgrubs + t.heralds),
      turretDamage: (): [number, number] => (me.turretDamage === undefined ? [0, 0] : [me.turretDamage, 1]),
    }[key]();
    top += amount;
    bottom += per;
  }
  return bottom > 0 ? top / bottom : null;
}

/**
 * How many of the newest stored games must be read whole: the last `rows`, and enough to hold my last 20
 * counted games in the scope, plus the earlier ones when there are enough of them to compare with.
 */
export function detailsNeeded(games: readonly StoredGameSummary[], scope: Scope, rows: number): number {
  // `games` comes newest first.
  const counted = games.flatMap((game, index) => (inScope(game, scope) ? [index] : []));
  const wanted =
    counted.length >= STAT_GAMES + STAT_MIN_EARLIER
      ? Math.min(counted.length, STAT_GAMES + STAT_MAX_EARLIER)
      : Math.min(counted.length, STAT_GAMES);
  return Math.max(rows, wanted > 0 ? (counted[wanted - 1] as number) + 1 : 0);
}

// ─── Patch trends ────────────────────────────────────────────────────────────────────────────────────

export interface Trend {
  championId: ChampionId;
  /** The win rate now, in percent. */
  wr: number;
  /** Points against the previous patch. */
  change: number;
}

const TRENDS_SHOWN = 3;

/**
 * The champions whose win rate rose and fell most against the previous patch, comparing one source with
 * itself, among those over the minimum share of the games in both.
 */
export function patchTrends(
  current: readonly MergedStat[],
  previous: readonly MergedStat[],
  source: SourceId,
  minSharePct: number,
): { rising: Trend[]; falling: Trend[] } {
  const ratesOf = (stats: readonly MergedStat[]): Map<ChampionId, number> =>
    new Map(
      stats.flatMap((stat) => {
        const own = stat.perSource.find((entry) => entry.source === source);
        const common = stat.share === null || 100 * stat.share >= minSharePct;
        return own && common ? [[stat.championId, own.wr] as const] : [];
      }),
    );
  const before = ratesOf(previous);
  const changed = [...ratesOf(current)].flatMap(([championId, wr]) => {
    const old = before.get(championId);
    return old === undefined ? [] : [{ championId, wr, change: wr - old }];
  });
  const byChange = changed.sort((a, b) => b.change - a.change || a.championId - b.championId);
  return {
    rising: byChange.filter((trend) => trend.change > 0).slice(0, TRENDS_SHOWN),
    falling: byChange
      .filter((trend) => trend.change < 0)
      .reverse()
      .slice(0, TRENDS_SHOWN),
  };
}
