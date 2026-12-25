/** What the idle view draws (ui-window.md, idle), from my stored games, the client and the trends. */
import {
  championTotals,
  DEFAULT_ROLE,
  GAME_MODES,
  type GameMode,
  inScope,
  kdaRatio,
  ladderLines,
  lanePartner,
  lpChanges,
  lpSeries,
  mainRole,
  matchupTotals,
  modeOfQueue,
  myParticipant,
  positionTotals,
  type RoleChoice,
  ROW_STAT,
  roleStats,
  rowStat,
  type RowStatKey,
  scopeTotal,
} from '../../domain/idle';
import { rankedQueue } from '../../domain/personal';
import type {
  ChampionListEntry,
  ClientStatus,
  LobbyInfo,
  Mastery,
  Phase,
  Rank,
  RankedQueue,
  Ranks,
  RankSnapshot,
  StoredGame,
  StoredGameSummary,
} from '../../domain/types';
import type {
  IdleGame,
  IdleRank,
  IdleRecent,
  IdleStatus,
  IdleTrends,
  IdleView,
} from '../../../shared/contract';

export const RECENT_ROWS = 20;
const CHAMPION_ROWS = 6;
/** The chart leaves this much LP above and below its line. */
const CHART_MARGIN_LP = 12;

export interface IdleInput {
  clientStatus: ClientStatus;
  phase: Phase;
  lobby: LobbyInfo | null;
  search: { since: string | null; estimatedS: number | null } | null;
  /** The game that just ended, when the client said which. */
  endedGameId: number | null;
  /** The position picked by hand; null follows the one I play most. */
  selectedRole: RoleChoice | null;
  /** The game mode every block about my games is of. */
  mode: GameMode;
  /** Every stored game, newest first. */
  summaries: readonly StoredGameSummary[];
  /** The newest of them with their details, newest first. */
  games: readonly StoredGame[];
  profile: { ranks: Ranks; mastery: readonly Mastery[]; loadedAt: string } | null;
  /** The ranks last read from the client, kept between runs. */
  lastRanks: Record<RankedQueue, { rank: Rank; seenAt: string } | null>;
  /** Every change of my rank seen in each queue, oldest first. */
  rankHistory: Record<RankedQueue, readonly RankSnapshot[]>;
  lists: readonly ChampionListEntry[];
  trends: IdleTrends | null;
  trendsLoading: boolean;
  gamesSync: IdleView['gamesSync'];
}

export function presentIdle(input: IdleInput): IdleView {
  const { summaries, games, mode } = input;
  const changes = lpChanges(summaries);
  const auto = mainRole(summaries);
  const role = input.selectedRole ?? auto ?? DEFAULT_ROLE;
  const scope = { mode, role };
  const champions = championTotals(summaries, scope).slice(0, CHAMPION_ROWS);
  const matchups = matchupTotals(summaries, scope);
  // Only two modes have a ladder: any other one shows the Solo/Duo one.
  const ladder: RankedQueue = mode === 'flex' ? 'flex' : 'solo';
  const series = lpSeries(ladder, summaries, input.rankHistory[ladder]);
  const values = series.map((point) => point.value);
  return {
    status: status(input, changes),
    modes: {
      mode,
      rows: GAME_MODES.map((id) => ({
        mode: id,
        ...scopeTotal(summaries, { mode: id, role: 'ALL' }),
        rank: id === 'solo' || id === 'flex' ? rank(input, id) : null,
      })),
    },
    positions: {
      role,
      auto,
      rows: positionTotals(summaries, mode),
      all: scopeTotal(summaries, { mode, role: 'ALL' }),
    },
    ladder,
    rank: rank(input, ladder),
    chart: series.map(({ rank: after, ...point }) => ({
      ...point,
      tier: after.tier,
      division: after.division,
      lp: after.lp,
    })),
    chartLines:
      values.length > 1
        ? ladderLines(Math.min(...values) - CHART_MARGIN_LP, Math.max(...values) + CHART_MARGIN_LP).map(
            ({ floor, tier, division }) => ({ value: floor, tier, division }),
          )
        : [],
    stats: roleStats(games, scope),
    recent: recent(
      games.filter((game) => inScope(game, scope)).slice(0, RECENT_ROWS),
      ROW_STAT[role],
      changes,
      // The LP of two ladders does not add up.
      mode === 'solo' || mode === 'flex',
    ),
    trends: input.trends,
    trendsLoading: input.trendsLoading,
    gamesSync: input.clientStatus === 'connected' ? input.gamesSync : null,
    champions:
      champions.length > 0
        ? {
            role,
            rows: champions.map((total) => ({
              ...total,
              mastery: input.profile?.mastery.find((m) => m.championId === total.championId)?.level ?? null,
              favorite: input.lists.some(
                (entry) => entry.championId === total.championId && entry.list === 'favorite',
              ),
            })),
          }
        : null,
    matchups: matchups.best.length > 0 ? { role, ...matchups } : null,
  };
}

function status(input: IdleInput, changes: ReadonlyMap<number, number>): IdleStatus {
  if (input.clientStatus === 'disconnected') return { kind: 'notRunning' };
  if (input.clientStatus === 'connecting') return { kind: 'connecting' };
  const queue = { queueId: input.lobby?.queueId ?? null, positions: input.lobby?.positions ?? [] };
  switch (input.phase) {
    case 'lobby':
      return { kind: 'lobby', ...queue };
    case 'matchmaking':
      return {
        kind: 'queue',
        ...queue,
        since: input.search?.since ?? null,
        estimateS: input.search?.estimatedS ?? null,
      };
    case 'readyCheck':
      return { kind: 'found' };
    case 'inGame':
      return { kind: 'inGame' };
    case 'postGame': {
      const game = input.games.find((g) => g.gameId === input.endedGameId);
      return {
        kind: 'over',
        game: game
          ? {
              win: game.win,
              championId: game.championId,
              partnerId: lanePartner(game),
              opponentId: game.laneOpponentId,
              lpChange: changes.get(game.gameId) ?? null,
            }
          : null,
      };
    }
    case 'idle':
    case 'champSelect':
      return { kind: 'home' };
  }
}

/** The client's rank in a queue; else the last one seen, or the one after my last stored game of it. */
function rank({ profile, lastRanks, summaries }: IdleInput, queue: RankedQueue): IdleRank | null {
  const found =
    profile?.ranks[queue] ??
    lastRanks[queue]?.rank ??
    summaries.find((game) => rankedQueue(game.queueId) === queue && game.rankAfter)?.rankAfter;
  return found ? { tier: found.tier, division: found.division, lp: found.lp } : null;
}

function recent(
  games: readonly StoredGame[],
  statKey: RowStatKey,
  changes: ReadonlyMap<number, number>,
  oneLadder: boolean,
): IdleRecent | null {
  const rows = games.flatMap((game): IdleGame[] => {
    const me = myParticipant(game);
    const mode = modeOfQueue(game.queueId);
    if (!me || !mode) return [];
    return [
      {
        gameId: game.gameId,
        playedAt: game.playedAt,
        mode,
        role: game.role,
        durationS: game.durationS,
        win: game.win,
        championId: game.championId,
        keystoneId: me.runes?.runeIds[0] ?? null,
        spells: me.spells,
        partnerId: lanePartner(game),
        opponentId: game.laneOpponentId,
        kills: me.kills,
        deaths: me.deaths,
        assists: me.assists,
        kda: kdaRatio(me),
        stat: rowStat([game], statKey),
        items: me.items.slice(0, 6).filter((item) => item > 0),
        lpChange: changes.get(game.gameId) ?? null,
      },
    ];
  });
  if (rows.length === 0) return null;
  const known = rows.flatMap((row) => (row.lpChange === null ? [] : [row.lpChange]));
  const wins = rows.filter((row) => row.win).length;
  const average = (read: (row: IdleGame) => number): number =>
    rows.reduce((total, row) => total + read(row), 0) / rows.length;
  return {
    games: rows,
    wins,
    losses: rows.length - wins,
    lpChange: oneLadder && known.length > 0 ? known.reduce((total, change) => total + change, 0) : null,
    kda: average((row) => row.kda),
    statKey,
    stat: rowStat(games, statKey),
  };
}
