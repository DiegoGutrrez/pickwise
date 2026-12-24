import { z } from 'zod';

/**
 * What lolalytics' `a1.lolalytics.com/mega` answers, validated at the edge (M5, D-022). Only the fields the
 * adapter reads are listed, so an unrelated addition does not count as a format change; the structural
 * fingerprint (`common/fingerprint.ts`) still sees every change of shape.
 */

/** Some numbers come as text (`"11.29"`). */
const numeric = z
  .union([z.number(), z.string().trim().min(1)])
  .transform(Number)
  .pipe(z.number().finite());

const count = z.number().int().nonnegative();

/** An unknown champion slug answers HTTP 200 with `{"status":404}` instead of an error status. */
export const notFoundSchema = z.object({ status: z.literal(404) });
export type NotFound = z.infer<typeof notFoundSchema>;

/** `schema` or the "not found" answer. */
export function orNotFound<S extends z.ZodType>(schema: S) {
  return z.union([notFoundSchema, schema]);
}

export function isNotFound(value: unknown): value is NotFound {
  return notFoundSchema.safeParse(value).success;
}

// ─── ep=counter ──────────────────────────────────────────────────────────────────────────────────────

export const counterSchema = z.object({
  stats: z.object({
    lane: z.string(),
    vsLane: z.string(),
    /** Players analysed (not games: a game has ten). */
    analysed: z.number().positive(),
    /** The average win rate of every player in this tier; ≈ 50 + the source's bias (calibration). */
    avgWr: z.number(),
    br: numeric,
    /** Pick rate, in percent of all games, in this lane. */
    pr: numeric,
    /** The champion's win rate in this lane. */
    wr: numeric,
  }),
  counters: z.array(
    z.object({
      cid: z.number().int().positive(),
      /** The queried champion's win rate against this opponent, in percent. */
      vsWr: z.number(),
      /** Games of the matchup. */
      n: count,
      /**
       * The queried champion's win rate expected from the opponent's own strength: `100 − the opponent's
       * win rate in the opposing lane` (checked against `ep=list`: `d1 = vsWr − allWr`).
       */
      allWr: z.number(),
    }),
  ),
});
export type CounterResponse = z.infer<typeof counterSchema>;

// ─── ep=build-team ───────────────────────────────────────────────────────────────────────────────────

/** The columns are fixed by `team_h`; a change of order would shift every number, so it is a format error. */
const teamColumns = z.tuple([
  z.literal('id'),
  z.literal('wr'),
  z.literal('d1'),
  z.literal('d2'),
  z.literal('pr'),
  z.literal('n'),
]);

const teamRow = z.tuple([
  z.number().int().positive(), // id: the ally's champion
  z.number(), // wr: the win rate of the pair, in percent
  z.number(), // d1
  z.number(), // d2
  z.number(), // pr: how often the ally is picked in that lane when the queried champion is played
  count, // n: games together
]);
export type TeamRow = z.infer<typeof teamRow>;

export const buildTeamSchema = z.object({
  team_h: teamColumns,
  /** Allies by lane (`top`, `jungle`, `middle`, `bottom`, `support`), never the queried champion's own. */
  team: z.record(z.string(), z.array(teamRow)),
});
export type BuildTeamResponse = z.infer<typeof buildTeamSchema>;

// ─── ep=list ─────────────────────────────────────────────────────────────────────────────────────────

export const listSchema = z.object({
  avgWr: z.number(),
  cid: z.record(
    z.string().regex(/^\d+$/),
    z.object({
      /** Share of the champion's games that are in this lane, in percent. */
      pctLane: z.number(),
      wr: z.number(),
      /** Pick rate in percent of all games. */
      pr: z.number(),
      /** Ban rate in percent of all games. */
      br: z.number(),
      games: count,
    }),
  ),
});
export type ListResponse = z.infer<typeof listSchema>;

// ─── ep=rune ─────────────────────────────────────────────────────────────────────────────────────────

/** `[runeId, win rate, pick rate, games]`, percents. */
const runeStat = z.tuple([z.number().int().positive(), z.number(), z.number(), count]);
const runeStatsBySlot = z.object({
  pri: z.array(runeStat),
  sec: z.array(runeStat),
  mod: z.array(runeStat),
});

export const runeSchema = z.object({
  header: z.object({ n: count }),
  summary: z.object({
    runes: z.object({
      pick: z.object({
        wr: z.number(),
        n: count,
        /** Indexes of the two paths in lolalytics' order: Precision, Domination, Sorcery, Resolve, Inspiration. */
        page: z.object({ pri: z.number().int(), sec: z.number().int() }),
        set: z.object({
          pri: z.array(z.number().int().positive()).length(4),
          sec: z.array(z.number().int().positive()).length(2),
          mod: z.array(z.number().int().positive()).length(3),
        }),
      }),
    }),
    pick: runeStatsBySlot,
    win: runeStatsBySlot,
  }),
  avgWinRate: z.number(),
});
export type RuneResponse = z.infer<typeof runeSchema>;

// ─── ep=build-itemset ────────────────────────────────────────────────────────────────────────────────

/** `["3869_3190_3047", games, wins]`: the items in buy order, joined with `_`. */
const itemPath = z.tuple([z.string().regex(/^\d+(_\d+)*$/), count, count]);

export const itemsetSchema = z.object({
  itemSets: z.object({
    /** The first N items bought, boots included. */
    itemBootSet3: z.array(itemPath),
    itemBootSet4: z.array(itemPath).default([]),
    itemBootSet5: z.array(itemPath).default([]),
    itemBootSet6: z.array(itemPath).default([]),
  }),
});
export type ItemsetResponse = z.infer<typeof itemsetSchema>;
