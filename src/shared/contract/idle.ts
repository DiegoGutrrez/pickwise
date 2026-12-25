/**
 * The idle view's model (D-042): IDs and raw numbers only. The renderer names champions and formats. No
 * names, Riot IDs or PUUIDs.
 */
import { z } from 'zod';
import { championIdSchema, isoDateTimeSchema, itemIdSchema, roleSchema, spellIdSchema } from './schemas';

const rankTierSchema = z.enum([
  'UNRANKED',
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
]);
const divisionSchema = z.enum(['I', 'II', 'III', 'IV']).nullable();
const count = z.int().nonnegative();
/** The game modes the view can be about (D-137), in the order they are listed. */
export const idleModeSchema = z.enum(['solo', 'flex', 'draft', 'swift', 'all']);
/** A position, or every one of them. */
export const idleRoleSchema = z.union([roleSchema, z.literal('ALL')]);

const queueFields = {
  queueId: z.int().nullable(),
  positions: z.array(z.union([roleSchema, z.literal('FILL')])),
};

/** The one large line of the view: what the client is doing. */
export const idleStatusSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('notRunning') }),
  z.strictObject({ kind: z.literal('connecting') }),
  z.strictObject({ kind: z.literal('home') }),
  z.strictObject({ kind: z.literal('lobby'), ...queueFields }),
  z.strictObject({
    kind: z.literal('queue'),
    ...queueFields,
    /** When the search started, for the live timer; null when the client does not say. */
    since: isoDateTimeSchema.nullable(),
    estimateS: z.number().positive().nullable(),
  }),
  z.strictObject({ kind: z.literal('found') }),
  z.strictObject({
    kind: z.literal('over'),
    /** The game just stored; null until it is. */
    game: z
      .strictObject({
        win: z.boolean(),
        championId: championIdSchema,
        partnerId: championIdSchema.nullable(),
        opponentId: championIdSchema.nullable(),
        lpChange: z.int().nullable(),
      })
      .nullable(),
  }),
  z.strictObject({ kind: z.literal('inGame') }),
]);

const standingFields = { tier: rankTierSchema, division: divisionSchema };

export const idleRankSchema = z.strictObject({ ...standingFields, lp: z.int() });

export const lpPointSchema = z.strictObject({
  /** These three are null for a rank seen outside a known game. */
  gameId: z.int().nullable(),
  championId: championIdSchema.nullable(),
  win: z.boolean().nullable(),
  at: z.string(),
  /** 100 points per division, Master and above continue. */
  value: z.int(),
  ...standingFields,
  lp: z.int(),
  change: z.int().nullable(),
});

export const idleStatKeySchema = z.enum([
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
]);

export const idleStatsSchema = z.strictObject({
  role: idleRoleSchema,
  games: count,
  /** How many earlier games `previous` is from; null without a comparison. */
  earlierGames: count.nullable(),
  stats: z.array(
    z.strictObject({ key: idleStatKeySchema, value: z.number(), previous: z.number().nullable() }),
  ),
});

export const idleGameSchema = z.strictObject({
  gameId: z.int(),
  playedAt: isoDateTimeSchema,
  mode: idleModeSchema.exclude(['all']),
  /** Null when the client's data does not tell. */
  role: roleSchema.nullable(),
  durationS: count,
  win: z.boolean(),
  championId: championIdSchema,
  keystoneId: z.int().nonnegative().nullable(),
  spells: z.tuple([spellIdSchema, spellIdSchema]),
  partnerId: championIdSchema.nullable(),
  opponentId: championIdSchema.nullable(),
  kills: count,
  deaths: count,
  assists: count,
  kda: z.number(),
  /** The figure `IdleRecent.statKey` names; null when the game cannot give it. */
  stat: z.number().nullable(),
  /** The six item slots, without the empty ones and the trinket. */
  items: z.array(itemIdSchema).max(6),
  lpChange: z.int().nullable(),
});

export const idleRecentSchema = z.strictObject({
  games: z.array(idleGameSchema),
  wins: count,
  losses: count,
  /** The sum of the known changes; null when none is known, or the games are of more than one ladder. */
  lpChange: z.int().nullable(),
  kda: z.number(),
  /** The position's figure shown beside the KDA, and its value over these games. */
  statKey: z.enum(['vision', 'killParticipation', 'csPerMin']),
  stat: z.number().nullable(),
});

const trendSchema = z.strictObject({ championId: championIdSchema, wr: z.number(), change: z.number() });

export const idleTrendsSchema = z.strictObject({
  /** My most played position (D-102); support until there are stored games. */
  role: roleSchema,
  patch: z.string(),
  previousPatch: z.string(),
  rising: z.array(trendSchema),
  falling: z.array(trendSchema),
});

export const idleChampionsSchema = z.strictObject({
  role: idleRoleSchema,
  rows: z.array(
    z.strictObject({
      championId: championIdSchema,
      games: count,
      wins: count,
      mastery: count.nullable(),
      favorite: z.boolean(),
    }),
  ),
});

const matchupSchema = z.strictObject({ championId: championIdSchema, wins: count, losses: count });

export const idleMatchupsSchema = z.strictObject({
  role: idleRoleSchema,
  best: z.array(matchupSchema),
  worst: z.array(matchupSchema),
});

export const idlePositionsSchema = z.strictObject({
  /** The position the blocks are about (D-114), or all of them (D-137). */
  role: idleRoleSchema,
  /** The one I play most: what the view follows until another is picked. */
  auto: roleSchema.nullable(),
  /** The five of them, with my stored games in each, of the mode picked. */
  rows: z.array(z.strictObject({ role: roleSchema, games: count, wins: count })),
  all: z.strictObject({ games: count, wins: count }),
});

export const idleModesSchema = z.strictObject({
  /** The game mode every block about my games is of (D-137). */
  mode: idleModeSchema,
  /** My stored games in each, whatever the position. `rank` is null without a ladder, or when it is unknown. */
  rows: z.array(
    z.strictObject({ mode: idleModeSchema, games: count, wins: count, rank: idleRankSchema.nullable() }),
  ),
});

export const idleViewSchema = z.strictObject({
  status: idleStatusSchema,
  modes: idleModesSchema,
  positions: idlePositionsSchema,
  /** The ranked queue `rank` and `chart` are of: Flex when that is the mode picked, else Solo/Duo. */
  ladder: z.enum(['solo', 'flex']),
  rank: idleRankSchema.nullable(),
  /** That rank over time, oldest first. */
  chart: z.array(lpPointSchema),
  /** The division floors the chart crosses, as faint lines; `value` is on the same scale as the points. */
  chartLines: z.array(z.strictObject({ value: z.int(), ...standingFields })),
  stats: idleStatsSchema.nullable(),
  recent: idleRecentSchema.nullable(),
  trends: idleTrendsSchema.nullable(),
  /** The trends are being asked for the first time: placeholders (D-048). */
  trendsLoading: z.boolean(),
  /** My games are being read from the client, or it did not list them and will be asked again. */
  gamesSync: z.enum(['loading', 'retrying']).nullable(),
  champions: idleChampionsSchema.nullable(),
  matchups: idleMatchupsSchema.nullable(),
});

export type IdleView = z.infer<typeof idleViewSchema>;
export type IdleStatus = z.infer<typeof idleStatusSchema>;
export type IdleRank = z.infer<typeof idleRankSchema>;
export type IdleLpPoint = z.infer<typeof lpPointSchema>;
export type IdlePositions = z.infer<typeof idlePositionsSchema>;
export type IdleModes = z.infer<typeof idleModesSchema>;
export type IdleMode = z.infer<typeof idleModeSchema>;
export type IdleStats = z.infer<typeof idleStatsSchema>;
export type IdleStatKey = z.infer<typeof idleStatKeySchema>;
export type IdleGame = z.infer<typeof idleGameSchema>;
export type IdleRecent = z.infer<typeof idleRecentSchema>;
export type IdleTrends = z.infer<typeof idleTrendsSchema>;
export type IdleChampions = z.infer<typeof idleChampionsSchema>;
export type IdleMatchups = z.infer<typeof idleMatchupsSchema>;
