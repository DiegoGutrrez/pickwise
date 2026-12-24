import { z } from 'zod';

/**
 * What the OP.GG adapter reads from each tool's answer (M5). Only the fields it uses are listed, and each is
 * checked: a missing or mistyped field is a `SourceFormatError` with the response's fingerprint (D-022).
 */

const count = z.number().int().nonnegative();
const share = z.number().min(0).max(1);

/** `lol_get_lane_matchup_guide`: JSON in the first text block. */
export const matchupGuideSchema = z.object({
  data: z.object({
    summary: z.object({
      id: z.number().int(),
      positions: z.array(
        z.object({
          name: z.string(),
          stats: z.object({
            play: count,
            win_rate: share,
            pick_rate: share.optional(),
            ban_rate: share.optional(),
          }),
        }),
      ),
    }),
    /** The champion against every opponent in its lane (the full list, whatever the opponent asked for). */
    counters: z.array(
      z
        .object({
          champion_id: z.number().int(),
          champion_name: z.string(),
          play: count,
          win: count,
        })
        .refine((row) => row.win <= row.play, { message: 'win is more than play' }),
    ),
  }),
});
export type MatchupGuide = z.output<typeof matchupGuideSchema>;

/** `lol_list_lane_meta_champions`: compact text, one list under `data.positions.<position>`. */
export const laneMetaSchema = z.object({
  data: z.object({
    positions: z.record(
      z.string(),
      z.array(
        z
          .object({
            champion: z.string(),
            play: count,
            win: count,
            pick_rate: share,
            ban_rate: share,
          })
          .refine((row) => row.win <= row.play, { message: 'win is more than play' }),
      ),
    ),
  }),
});
export type LaneMeta = z.output<typeof laneMetaSchema>;

/** `lol_get_champion_synergies`: compact text, the top partners. */
export const synergiesSchema = z.object({
  data: z.object({
    synergies: z.array(
      z
        .object({
          champion_name: z.string(),
          synergy_champion_name: z.string(),
          synergy_position: z.string(),
          play: count,
          win: count,
        })
        .refine((row) => row.win <= row.play, { message: 'win is more than play' }),
    ),
  }),
});
export type Synergies = z.output<typeof synergiesSchema>;
