import { z } from 'zod';

/**
 * The shapes of what the League client sends (M1). They are deliberately loose: only the fields Pickwise
 * reads are required, everything else is dropped, so a new field in a client patch does not break us. A
 * missing or retyped field we do read fails the parse (`LcuFormatError`) instead of becoming a wrong number.
 * Nothing in this file leaves `infrastructure/lcu`.
 */

const int = z.number().int();

// ─── Gameflow and champ select ───────────────────────────────────────────────────────────────────────

export const gameflowPhaseSchema = z.string();

// Their shape was never captured, so every field may be missing or anything else.
export const lobbySchema = z.object({
  gameConfig: z
    .object({ queueId: int.optional().catch(undefined) })
    .optional()
    .catch(undefined),
  localMember: z
    .object({
      firstPositionPreference: z.string().optional().catch(undefined),
      secondPositionPreference: z.string().optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});

export const matchSearchSchema = z.object({
  timeInQueue: z.number().optional().catch(undefined),
  estimatedQueueTime: z.number().optional().catch(undefined),
});

const champSelectPlayerSchema = z.object({
  cellId: int,
  championId: int.default(0),
  championPickIntent: int.default(0),
  assignedPosition: z.string().default(''),
  spell1Id: int.default(0),
  spell2Id: int.default(0),
});

const champSelectActionSchema = z.object({
  id: int,
  actorCellId: int,
  championId: int.default(0),
  completed: z.boolean().default(false),
  isInProgress: z.boolean().default(false),
  isAllyAction: z.boolean().default(false),
  type: z.string(),
});

export const champSelectSessionSchema = z.object({
  localPlayerCellId: int,
  myTeam: z.array(champSelectPlayerSchema),
  theirTeam: z.array(champSelectPlayerSchema),
  actions: z.array(z.array(champSelectActionSchema)).default([]),
  bans: z
    .object({
      myTeamBans: z.array(int).default([]),
      theirTeamBans: z.array(int).default([]),
    })
    .default({ myTeamBans: [], theirTeamBans: [] }),
  timer: z
    .object({
      phase: z.string().default(''),
      adjustedTimeLeftInPhase: z.number().default(0),
    })
    .default({ phase: '', adjustedTimeLeftInPhase: 0 }),
});
export type ChampSelectSession = z.infer<typeof champSelectSessionSchema>;

/** `/lol-end-of-game/v1/eog-stats-block`: only the game ID matters. */
export const eogStatsBlockSchema = z.object({ gameId: int });

// ─── Personal data ───────────────────────────────────────────────────────────────────────────────────

export const summonerSchema = z.object({
  puuid: z.string().min(1),
  gameName: z.string().default(''),
  displayName: z.string().default(''),
  tagLine: z.string().default(''),
  summonerLevel: int.default(0),
  profileIconId: int.default(0),
});

const rankedEntrySchema = z.object({
  tier: z.string().default(''),
  division: z.string().default(''),
  leaguePoints: int.default(0),
  wins: int.default(0),
  losses: int.default(0),
});

export type RankedEntryJson = z.infer<typeof rankedEntrySchema>;

export const rankedStatsSchema = z.object({
  queueMap: z.record(z.string(), rankedEntrySchema).default({}),
});

export const masterySchema = z.array(
  z.object({
    championId: int,
    championLevel: int.default(0),
    championPoints: int.default(0),
    lastPlayTime: z.number().default(0),
  }),
);

const participantTimelineSchema = z
  .object({ lane: z.string().default(''), role: z.string().default('') })
  .default({ lane: '', role: '' });

const participantStatsSchema = z.object({
  win: z.boolean().default(false),
  kills: int.default(0),
  deaths: int.default(0),
  assists: int.default(0),
  visionScore: int.default(0),
  wardsPlaced: int.default(0),
  wardsKilled: int.default(0),
  visionWardsBoughtInGame: int.default(0),
  totalMinionsKilled: int.default(0),
  neutralMinionsKilled: int.default(0),
  goldEarned: int.default(0),
  totalDamageDealtToChampions: int.default(0),
  damageDealtToTurrets: int.default(0),
  item0: int.default(0),
  item1: int.default(0),
  item2: int.default(0),
  item3: int.default(0),
  item4: int.default(0),
  item5: int.default(0),
  item6: int.default(0),
  perk0: int.default(0),
  perk1: int.default(0),
  perk2: int.default(0),
  perk3: int.default(0),
  perk4: int.default(0),
  perk5: int.default(0),
  perkPrimaryStyle: int.default(0),
  perkSubStyle: int.default(0),
});

const participantSchema = z.object({
  participantId: int,
  teamId: int,
  championId: int,
  spell1Id: int.default(0),
  spell2Id: int.default(0),
  stats: participantStatsSchema,
  timeline: participantTimelineSchema,
});

const gameHeaderShape = {
  gameId: int,
  gameCreation: z.number(),
  gameDuration: z.number().default(0),
  gameVersion: z.string().default(''),
  queueId: int.default(0),
};

const identitySchema = z.object({
  participantId: int,
  player: z.object({ puuid: z.string().default('') }),
});

/** `/lol-match-history/v1/products/lol/current-summoner/matches`. */
export const matchHistorySchema = z.object({
  games: z.object({
    games: z.array(
      z.object({
        ...gameHeaderShape,
        participants: z.array(participantSchema).min(1),
        participantIdentities: z.array(identitySchema).default([]),
      }),
    ),
  }),
});

/** `/lol-match-history/v1/games/{id}`. */
export const gameDetailSchema = z.object({
  ...gameHeaderShape,
  participants: z.array(participantSchema),
  participantIdentities: z.array(identitySchema),
  teams: z
    .array(
      z.object({
        teamId: int,
        dragonKills: int.default(0),
        riftHeraldKills: int.default(0),
        hordeKills: int.default(0),
      }),
    )
    .default([]),
});
export type GameDetailJson = z.infer<typeof gameDetailSchema>;

// ─── Rune pages and spells ───────────────────────────────────────────────────────────────────────────

export const runePagesSchema = z.array(
  z.object({
    id: int,
    name: z.string().default(''),
    primaryStyleId: int.default(0),
    subStyleId: int.default(0),
    selectedPerkIds: z.array(int).default([]),
    current: z.boolean().default(false),
    isEditable: z.boolean().default(true),
    isValid: z.boolean().default(true),
  }),
);

export const perksInventorySchema = z.object({
  canAddCustomPage: z.boolean(),
});

export const createdRunePageSchema = z.object({ id: int });
