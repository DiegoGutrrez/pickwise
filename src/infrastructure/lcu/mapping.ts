import type { z } from 'zod';
import type {
  ChampionId,
  ChampSelectAction,
  ChampSelectCell,
  ChampSelectSnapshot,
  ChampSelectTimerPhase,
  Division,
  GameDetail,
  GameParticipant,
  GameSummary,
  LobbyInfo,
  Mastery,
  MatchSearch,
  Me,
  Phase,
  Rank,
  RankedTier,
  Ranks,
  Role,
  RunePageInfo,
  RuneSelection,
} from '../../core/domain/types';
import { LcuFormatError } from './errors';
import {
  type ChampSelectSession,
  type GameDetailJson,
  type RankedEntryJson,
  champSelectSessionSchema,
  gameDetailSchema,
  lobbySchema,
  masterySchema,
  matchSearchSchema,
  matchHistorySchema,
  rankedStatsSchema,
  runePagesSchema,
  summonerSchema,
} from './schemas';

/** Validates a client response; a mismatch is a typed error naming what failed (never the data). */
export function parseLcu<S extends z.ZodType>(what: string, schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  throw new LcuFormatError(
    what,
    result.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
  );
}

// ─── Gameflow ────────────────────────────────────────────────────────────────────────────────────────

/** The client's gameflow phase names, mapped to `Phase`. Unknown names count as idle. */
export function mapPhase(raw: string): Phase {
  switch (raw) {
    case 'Lobby':
    case 'CheckedIntoTournament':
      return 'lobby';
    case 'Matchmaking':
      return 'matchmaking';
    case 'ReadyCheck':
      return 'readyCheck';
    case 'ChampSelect':
      return 'champSelect';
    case 'GameStart':
    case 'InProgress':
    case 'Reconnect':
      return 'inGame';
    case 'WaitingForStats':
    case 'PreEndOfGame':
    case 'EndOfGame':
      return 'postGame';
    default:
      // None, FailedToLaunch, TerminatedInError, or a phase added by a later patch.
      return 'idle';
  }
}

// ─── Lobby and matchmaking ───────────────────────────────────────────────────────────────────────────

const LOBBY_POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY', 'FILL'] as const;

/**
 * My queue and my positions, and nothing else: the lobby also carries other players' names and IDs, which are
 * never mapped, kept or logged (D-050). Anything unexpected is "unknown", never an error.
 */
export function mapLobby(raw: unknown): LobbyInfo | null {
  const parsed = lobbySchema.safeParse(raw);
  if (!parsed.success) return null;
  const { gameConfig, localMember } = parsed.data;
  const chosen = [localMember?.firstPositionPreference, localMember?.secondPositionPreference];
  return {
    queueId: gameConfig?.queueId ?? null,
    positions: chosen.flatMap((value) => LOBBY_POSITIONS.find((position) => position === value) ?? []),
  };
}

/** The time in queue and the estimate, in seconds; null when the client is not searching or says neither. */
export function mapMatchSearch(raw: unknown): MatchSearch | null {
  const parsed = matchSearchSchema.safeParse(raw);
  if (!parsed.success || parsed.data.timeInQueue === undefined) return null;
  const { timeInQueue, estimatedQueueTime } = parsed.data;
  return {
    timeInQueueS: Math.max(0, timeInQueue),
    estimatedS: estimatedQueueTime !== undefined && estimatedQueueTime > 0 ? estimatedQueueTime : null,
  };
}

// ─── Champ select ────────────────────────────────────────────────────────────────────────────────────

const POSITIONS: Record<string, Role> = {
  top: 'TOP',
  jungle: 'JUNGLE',
  middle: 'MIDDLE',
  bottom: 'BOTTOM',
  utility: 'UTILITY',
};

const TIMER_PHASES: Record<string, ChampSelectTimerPhase> = {
  PLANNING: 'PLANNING',
  BAN_PICK: 'BAN_PICK',
  FINALIZATION: 'FINALIZATION',
  GAME_STARTING: 'GAME_STARTING',
};

const nonZero = (id: number): ChampionId | null => (id > 0 ? id : null);

type SessionPlayer = ChampSelectSession['myTeam'][number];
type SessionAction = ChampSelectSession['actions'][number][number];

/**
 * One slot. `championId` is the locked champion (the client fills the player's own field on lock, and the
 * completed pick action carries it too); `hoverChampionId` is what the player is considering: the champion
 * of the pick action in progress (this is how enemy hovers show, D-024) or, on my team, the pick intent.
 * No names or IDs of people are copied (D-050).
 */
function mapCell(player: SessionPlayer, actions: SessionAction[]): ChampSelectCell {
  const picks = actions.filter((a) => a.type === 'pick' && a.actorCellId === player.cellId);
  const locked =
    nonZero(player.championId) ?? nonZero(picks.find((a) => a.completed)?.championId ?? 0) ?? null;
  const hover =
    nonZero(picks.find((a) => a.isInProgress)?.championId ?? 0) ?? nonZero(player.championPickIntent);
  return {
    cellId: player.cellId,
    championId: locked,
    hoverChampionId: hover !== null && hover !== locked ? hover : null,
    assignedRole: POSITIONS[player.assignedPosition.toLowerCase()] ?? null,
    spells: player.spell1Id > 0 && player.spell2Id > 0 ? [player.spell1Id, player.spell2Id] : null,
  };
}

function mapAction(action: SessionAction): ChampSelectAction {
  return {
    id: action.id,
    actorCellId: action.actorCellId,
    type: action.type === 'pick' || action.type === 'ban' ? action.type : 'other',
    championId: nonZero(action.championId),
    completed: action.completed,
    inProgress: action.isInProgress,
  };
}

/** Bans only appear in `actions` (the top-level field is empty in the recordings), so both are merged. */
function collectBans(topLevel: number[], actions: SessionAction[], ally: boolean): ChampionId[] {
  const fromActions = actions
    .filter((a) => a.type === 'ban' && a.completed && a.isAllyAction === ally)
    .map((a) => a.championId);
  return [...new Set([...topLevel, ...fromActions].filter((id) => id > 0))];
}

/** `/lol-champ-select/v1/session` to a snapshot. `receivedAt` is when the adapter got it. */
export function mapChampSelect(raw: unknown, receivedAt: string): ChampSelectSnapshot {
  const session = parseLcu('champ select session', champSelectSessionSchema, raw);
  const actions = session.actions.flat();
  return {
    localCellId: session.localPlayerCellId,
    myTeam: session.myTeam.map((p) => mapCell(p, actions)),
    theirTeam: session.theirTeam.map((p) => mapCell(p, actions)),
    bans: {
      myTeam: collectBans(session.bans.myTeamBans, actions, true),
      theirTeam: collectBans(session.bans.theirTeamBans, actions, false),
    },
    actions: actions.map(mapAction),
    timer: {
      phase: TIMER_PHASES[session.timer.phase] ?? 'UNKNOWN',
      remainingMs: Math.max(0, Math.round(session.timer.adjustedTimeLeftInPhase)),
    },
    receivedAt,
  };
}

// ─── Personal data ───────────────────────────────────────────────────────────────────────────────────

export function mapMe(raw: unknown): Me {
  const s = parseLcu('summoner', summonerSchema, raw);
  return {
    puuid: s.puuid,
    gameName: s.gameName || s.displayName,
    tagLine: s.tagLine,
    summonerLevel: s.summonerLevel,
    profileIconId: s.profileIconId,
  };
}

const RANKED_TIERS: readonly RankedTier[] = [
  'IRON',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'EMERALD',
  'DIAMOND',
  'MASTER',
  'GRANDMASTER',
  'CHALLENGER',
];
const DIVISIONS: readonly Division[] = ['I', 'II', 'III', 'IV'];

/** Ranked Solo/Duo and Flex. No entry, or a tier the client does not name, is unranked. */
export function mapRanks(raw: unknown): Ranks {
  const { queueMap } = parseLcu('ranked stats', rankedStatsSchema, raw);
  return { solo: mapRank(queueMap['RANKED_SOLO_5x5']), flex: mapRank(queueMap['RANKED_FLEX_SR']) };
}

function mapRank(entry: RankedEntryJson | undefined): Rank {
  const tier = RANKED_TIERS.find((t) => t === entry?.tier.toUpperCase());
  if (!entry || !tier) {
    return { tier: 'UNRANKED', division: null, lp: 0, wins: entry?.wins ?? 0, losses: entry?.losses ?? 0 };
  }
  return {
    tier,
    division: DIVISIONS.find((d) => d === entry.division) ?? null,
    lp: entry.leaguePoints,
    wins: entry.wins,
    losses: entry.losses,
  };
}

export function mapMastery(raw: unknown): Mastery[] {
  return parseLcu('champion mastery', masterySchema, raw).map((m) => ({
    championId: m.championId,
    level: m.championLevel,
    points: m.championPoints,
    lastPlayedAt: m.lastPlayTime > 0 ? new Date(m.lastPlayTime).toISOString() : null,
  }));
}

type TimelineJson = GameDetailJson['participants'][number]['timeline'];

/**
 * The client's lane and role are unreliable (M8): two supports on one team, `TOP/DUO`. This only translates
 * them; the matchup heuristics (support item) live in the personal service.
 */
export function mapGameRole({ lane, role }: TimelineJson): Role | null {
  if (role === 'SUPPORT' || role === 'DUO_SUPPORT') return 'UTILITY';
  switch (lane) {
    case 'TOP':
      return 'TOP';
    case 'JUNGLE':
      return 'JUNGLE';
    case 'MIDDLE':
    case 'MID':
      return 'MIDDLE';
    case 'BOTTOM':
    case 'BOT':
      return 'BOTTOM';
    default:
      return null;
  }
}

/** "16.24.846.9498" to "16.24". */
export function patchOf(gameVersion: string): string {
  return gameVersion.split('.').slice(0, 2).join('.');
}

const isoOf = (epochMs: number): string => new Date(epochMs).toISOString();

type ParticipantJson = GameDetailJson['participants'][number];

function mapRunes(stats: ParticipantJson['stats']): RuneSelection | null {
  const runeIds = [stats.perk0, stats.perk1, stats.perk2, stats.perk3, stats.perk4, stats.perk5];
  if (runeIds.some((id) => id === 0) || stats.perkPrimaryStyle === 0 || stats.perkSubStyle === 0) return null;
  // The history has no stat shards, only the six runes of the two paths.
  return { primaryStyleId: stats.perkPrimaryStyle, subStyleId: stats.perkSubStyle, runeIds };
}

function mapParticipant(p: ParticipantJson): GameParticipant {
  const s = p.stats;
  return {
    participantId: p.participantId,
    teamId: p.teamId === 200 ? 200 : 100,
    championId: p.championId,
    role: mapGameRole(p.timeline),
    win: s.win,
    spells: [p.spell1Id, p.spell2Id],
    runes: mapRunes(s),
    items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6],
    kills: s.kills,
    deaths: s.deaths,
    assists: s.assists,
    visionScore: s.visionScore,
    wardsPlaced: s.wardsPlaced,
    wardsKilled: s.wardsKilled,
    controlWardsBought: s.visionWardsBoughtInGame,
    creepScore: s.totalMinionsKilled + s.neutralMinionsKilled,
    goldEarned: s.goldEarned,
    damageToChampions: s.totalDamageDealtToChampions,
    turretDamage: s.damageDealtToTurrets,
  };
}

/** The list of my recent games: each entry only has my own player. Newest first. */
export function mapMatchHistory(raw: unknown): GameSummary[] {
  const history = parseLcu('match history', matchHistorySchema, raw);
  const games: GameSummary[] = [];
  for (const game of history.games.games) {
    // The list only carries me, so the first participant is mine.
    const me = game.participants[0];
    if (!me) continue;
    games.push({
      gameId: game.gameId,
      playedAt: isoOf(game.gameCreation),
      queueId: game.queueId,
      durationS: game.gameDuration,
      championId: me.championId,
      role: mapGameRole(me.timeline),
      win: me.stats.win,
    });
  }
  return games.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

/**
 * A finished game, all ten players. Players are matched to me by PUUID, which is compared here and never
 * copied into the result or the logs.
 */
export function mapGameDetail(raw: unknown, myPuuid: string): GameDetail {
  const game = parseLcu('game detail', gameDetailSchema, raw);
  const mine = game.participantIdentities.find((i) => i.player.puuid === myPuuid);
  if (!mine) throw new LcuFormatError('game detail', ['the signed-in player is not in this game']);
  return {
    gameId: game.gameId,
    playedAt: isoOf(game.gameCreation),
    queueId: game.queueId,
    patch: patchOf(game.gameVersion),
    durationS: game.gameDuration,
    myParticipantId: mine.participantId,
    participants: game.participants.map(mapParticipant),
    teams: game.teams.map((team) => ({
      teamId: team.teamId === 200 ? 200 : 100,
      dragons: team.dragonKills,
      heralds: team.riftHeraldKills,
      voidgrubs: team.hordeKills,
    })),
  };
}

// ─── Rune pages ──────────────────────────────────────────────────────────────────────────────────────

export function mapRunePages(raw: unknown): RunePageInfo[] {
  return parseLcu('rune pages', runePagesSchema, raw).map((p) => ({
    id: p.id,
    name: p.name,
    primaryStyleId: p.primaryStyleId,
    subStyleId: p.subStyleId,
    runeIds: p.selectedPerkIds,
    isEditable: p.isEditable,
    isActive: p.current,
  }));
}
