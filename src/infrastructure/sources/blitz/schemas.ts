import { z } from 'zod';

/**
 * What we read from Blitz's JSON API (`data.v2.iesdev.com`, external-apis.md). Only the fields the adapter
 * uses are listed: unknown keys are ignored, so the source adding a field is not a format change, but a used
 * field going missing or changing type is, and it fails with the structural fingerprint (D-022).
 *
 * Win rates come as fractions (0.51) and are never used: only `games` and `wins` are (D-009); where a row has
 * no `wins`, they are derived from games and the fraction.
 */

const count = z.number().int().nonnegative();
const fraction = z.number().min(0).max(1);

/** `{ data: [...] }`; `meta` is ignored. */
function envelope<S extends z.ZodType>(row: S) {
  return z.object({ data: z.array(row) });
}

// ─── Matchups, synergies, tier list ──────────────────────────────────────────────────────────────────

const matchupRow = z.object({
  matchup_champion_id: z.number().int(),
  games: count,
  wins: count,
  patch: z.string(),
  /** The subject's own games and win rate in its role, on the row's patch. */
  champion_num_games: count,
  champion_win_rate: fraction,
  /** The opponent's own games and win rate in the same role, on the row's patch. */
  enemy_champion_num_games: count,
  enemy_champion_win_rate: fraction,
});
export const matchupsResponse = envelope(matchupRow);
export type MatchupRow = z.output<typeof matchupRow>;

const synergyRow = z.object({
  ally_champion_id: z.number().int(),
  games: count,
  wins: count,
  patch: z.string(),
  champion_num_games: count,
  champion_win_rate: fraction,
  ally_champion_num_games: count,
  ally_champion_win_rate: fraction,
});
export const synergiesResponse = envelope(synergyRow);
export type SynergyRow = z.output<typeof synergyRow>;

const tierListRow = z.object({
  champion_id: z.number().int(),
  games: count,
  win_rate: fraction,
  pick_rate: fraction.nullish(),
  champion_ban_rate: fraction.nullish(),
  patch: z.string(),
});
export const tierListResponse = envelope(tierListRow);
export type TierListRow = z.output<typeof tierListRow>;

// ─── Item stats ──────────────────────────────────────────────────────────────────────────────────────

const itemStatsRow = z.object({
  item_id: z.number().int(),
  num_games: count,
  num_wins: count,
  /** Win rate minus the win rate before buying the item, as a fraction (WRI). */
  wpa: z.number().nullish(),
  pick_rate: fraction.nullish(),
  patch: z.string(),
  /** `ALL`, or the slot when the query asks for one. */
  item_slot: z.union([z.string(), z.number()]).nullish(),
  /** `ALL`, or the opponent when the query asks for one. */
  match_up_champion_id: z.union([z.string(), z.number()]).nullish(),
});
export const itemStatsResponse = envelope(itemStatsRow);
export type ItemStatsRow = z.output<typeof itemStatsRow>;

// ─── Builds (`champion_builds_tags`) ─────────────────────────────────────────────────────────────────

/** Item IDs come as numbers in some lists and as strings in others. */
const itemId = z.coerce.number().int().positive();

const countsWithRates = {
  games: count,
  wins: count,
  pick_rate: fraction.nullish(),
};

const buildRow = z.object({
  ...countsWithRates,
  patch: z.string(),
  /** The variant's name tags: `["Tank"]`, `["Heal & Shield"]`, `["Crit", "On-Hit"]`. */
  name_tags: z.array(z.string()),
  /** The core in buy order, as one string of IDs: `"6620,3158,6617"`. */
  coreItems: z.array(z.object({ ...countsWithRates, itemIds: z.string() })),
  /**
   * What is bought after a core, by the core's IDs sorted ascending (`"3158,6617,6620"`), then by how many
   * items came after it (`"1"`, `"2"`, `"3"`). The IDs of each option are sorted, not in buy order.
   */
  itemsAfterCore: z.record(
    z.string(),
    z.record(z.string(), z.array(z.object({ games: count, wins: count, itemIds: z.array(itemId) }))),
  ),
  /** Every item bought with the build, the core's included, with its average place in the order (from 0). */
  situationalItems: z
    .array(z.object({ games: count, wins: count, itemId, averageIndex: z.number() }))
    .nullish(),
  startingItems: z.array(z.object({ ...countsWithRates, itemIds: z.array(itemId) })),
  summonerSpells: z.array(
    z.object({ ...countsWithRates, summonerSpellIds: z.tuple([z.number().int(), z.number().int()]) }),
  ),
  /** One number per level: 1 = Q, 2 = W, 3 = E, 4 = R. */
  skillOrders: z.array(z.object({ ...countsWithRates, skillOrder: z.array(z.number().int().min(1).max(4)) })),
  keystone: z.array(
    z.object({
      games: count,
      wins: count,
      pick_rate: fraction.nullish(),
      keystone_id: z.number().int(),
      treeId: z.number().int(),
    }),
  ),
  /**
   * Stats per rune and slot, not whole pages. `index` 0 to 2 are the three rows of the tree when it is the
   * primary path, 3 and 4 are the two picks when it is the secondary path. `treeId` 0 is junk.
   */
  runes: z.array(
    z.object({
      games: count,
      wins: count,
      pick_rate: fraction.nullish(),
      runeId: z.number().int(),
      treeId: z.number().int(),
      index: z.number().int(),
    }),
  ),
  shards: z.object({
    offenseShard: z.array(shardRow()),
    flexShard: z.array(shardRow()),
    defenseShard: z.array(shardRow()),
  }),
});

function shardRow() {
  return z.object({
    games: count,
    wins: count,
    pick_rate: fraction.nullish(),
    shard_id: z.coerce.number().int(),
  });
}

export const buildsResponse = envelope(buildRow);
export type BuildRow = z.output<typeof buildRow>;
