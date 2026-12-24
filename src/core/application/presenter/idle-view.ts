/** What the idle view draws (ui-window.md, idle), from my stored games, the client and the trends. */
import {
  championTotals,
  DEFAULT_ROLE,
  kdaRatio,
  ladderLines,
  lanePartner,
  lpChanges,
  lpSeries,
  mainRole,
  matchupTotals,
  myParticipant,
  nextStep,
  positionTotals,
  ROW_STAT,
  roleStats,
  rowStat,
  type RowStatKey,
  SOLO_QUEUE_ID,
} from '../../domain/idle';
import { countsForRecord } from '../../domain/personal';
import type {
  ChampionListEntry,
  ClientStatus,
  LobbyInfo,
  Mastery,
  Phase,
  Rank,
  RankSnapshot,
  Role,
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
  selectedRole: Role | null;
  /** Every stored game, newest first. */
  summaries: readonly StoredGameSummary[];
  /** The newest of them with their details, newest first. */
  games: readonly StoredGame[];
  profile: { rank: Rank; mastery: readonly Mastery[]; loadedAt: string } | null;
  /** The rank last read from the client, kept between runs. */
  lastRank: { rank: Rank; seenAt: string } | null;
  /** Every change of my rank seen, oldest first. */
  rankHistory: readonly RankSnapshot[];
  lists: readonly ChampionListEntry[];
  trends: IdleTrends | null;
  trendsLoading: boolean;
  gamesSync: IdleView['gamesSync'];
}

export function presentIdle(input: IdleInput): IdleView {
  const { summaries, games } = input;
  const changes = lpChanges(summaries);
  const auto = mainRole(summaries);
  const role = input.selectedRole ?? auto ?? DEFAULT_ROLE;
  const inRole = games.filter((game) => countsForRecord(game, role));
  const champions = championTotals(summaries, role).slice(0, CHAMPION_ROWS);
  const matchups = matchupTotals(summaries, role);
  const series = lpSeries(summaries, input.rankHistory);
  const values = series.map((point) => point.value);
  return {
    status: status(input, changes),
    positions: { role, auto, rows: positionTotals(summaries) },
    rank: rank(input),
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
    stats: roleStats(games, role),
    recent: recent(inRole.slice(0, RECENT_ROWS), ROW_STAT[role], changes),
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

/** The client's rank; else the last one seen, or the one after my last stored game. */
function rank({ profile, lastRank, summaries }: IdleInput): IdleRank | null {
  const found =
    profile?.rank ??
    lastRank?.rank ??
    summaries.find((game) => game.queueId === SOLO_QUEUE_ID && game.rankAfter)?.rankAfter;
  return found ? { ...found, next: nextStep(found) } : null;
}

function recent(
  games: readonly StoredGame[],
  statKey: RowStatKey,
  changes: ReadonlyMap<number, number>,
): IdleRecent | null {
  const rows = games.flatMap((game): IdleGame[] => {
    const me = myParticipant(game);
    if (!me) return [];
    return [
      {
        gameId: game.gameId,
        playedAt: game.playedAt,
        queueId: game.queueId,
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
    lpChange: known.length > 0 ? known.reduce((total, change) => total + change, 0) : null,
    kda: average((row) => row.kda),
    statKey,
    stat: rowStat(games, statKey),
  };
}
