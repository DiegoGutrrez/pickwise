import { z } from 'zod';
import {
  blindSortSchema,
  focusAxisSchema,
  championIdSchema,
  counterSortSchema,
  isoDateTimeSchema,
  itemIdSchema,
  regionSchema,
  roleSchema,
  runeIdSchema,
  runeSelectionSchema,
  sourceIdSchema,
  spellIdSchema,
  tierSchema,
} from './schemas';

/**
 * What the champ select, build and settings views draw (ui-window.md). The presenter in main fills them.
 *
 * - IDs only: names and icons come from the static bundle (M4, M12), so the language can change.
 * - Numbers are raw (win rates in percent, shares from 0 to 1); the renderer formats them (M13).
 * - No player names, Riot IDs or PUUIDs anywhere (D-050, D-053). The schemas are strict, so an extra field
 *   fails validation.
 */

export type Role = z.infer<typeof roleSchema>;
export type SourceId = z.infer<typeof sourceIdSchema>;
export type Tier = z.infer<typeof tierSchema>;
export type CounterSort = z.infer<typeof counterSortSchema>;
export type BlindSort = z.infer<typeof blindSortSchema>;
export type RuneSelection = z.infer<typeof runeSelectionSchema>;

export const abilitySchema = z.enum(['Q', 'W', 'E', 'R']);
export type Ability = z.infer<typeof abilitySchema>;

/** Lane order of the team strips (D-040). */
export const LANE_ORDER: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

const cellIdSchema = z.int().nonnegative();
const countSchema = z.int().nonnegative();
const spellPairSchema = z.tuple([spellIdSchema, spellIdSchema]);

// ─── Champ select (D-040, D-045, D-051) ─────────────────────────────────────────────────────────────

export const badgeKindSchema = z.enum(['hot', 'realCounter', 'favorite', 'penalized', 'lowSample']);
export type BadgeKind = z.infer<typeof badgeKindSchema>;
/** Badges in their display order (D-039, D-010, D-012, D-020). */
export const BADGE_ORDER: readonly BadgeKind[] = badgeKindSchema.options;

/** One slot of a team strip, in lane order. */
export const teamSlotViewSchema = z.strictObject({
  role: roleSchema,
  /** null for an empty slot (nobody holds this role yet). */
  cellId: cellIdSchema.nullable(),
  championId: championIdSchema.nullable(),
  /** Hovering, not locked: dashed border and *hovering* (D-024). */
  hovering: z.boolean(),
  isMe: z.boolean(),
  /** My bot lane partner (D-015). */
  isPartner: z.boolean(),
  /** Enemies: guessed (D-025) or set by the user (pin). My team: from the client. */
  roleSource: z.enum(['client', 'guessed', 'manual']),
});
export type TeamSlotView = z.infer<typeof teamSlotViewSchema>;

export const banViewSchema = z.strictObject({
  championId: championIdSchema,
  /** Played in my position, so my lists miss it: it keeps its colour (D-140). */
  inMyRole: z.boolean(),
});
export type BanView = z.infer<typeof banViewSchema>;

/** A row of the counters, duos or blind list. */
export const listRowViewSchema = z.strictObject({
  championId: championIdSchema,
  /** Shown win rate, in percent (section 9). */
  winRate: z.number(),
  /** The candidate's usual win rate in its role, in percent. */
  baseWinRate: z.number(),
  games: z.number().nonnegative(),
  /** Games per source, for the breakdown tooltip. */
  perSource: z.array(z.strictObject({ source: sourceIdSchema, games: z.number().nonnegative() })),
  badges: z.array(badgeKindSchema),
});
export type ListRowView = z.infer<typeof listRowViewSchema>;

/** A row of best picks: the overlap of counters and duos. */
export const bestRowViewSchema = z.strictObject({
  championId: championIdSchema,
  counterWinRate: z.number(),
  duoWinRate: z.number(),
  /** (counter − 50) + (duo − 50), in points. */
  score: z.number(),
  badges: z.array(badgeKindSchema),
});
export type BestRowView = z.infer<typeof bestRowViewSchema>;

/** A build variant as a small card (focused candidate) or a full card (build view). */
export const variantSummaryViewSchema = z.strictObject({
  /** `BuildVariant.key`. */
  key: z.string(),
  /** The source's or the table's name (*Tank*, *AP*); null shows the keystone's name (D-055 open). */
  name: z.string().nullable(),
  keystoneId: runeIdSchema,
  /** The most played spell pair; null when the source gives none. */
  spells: spellPairSchema.nullable(),
  winRate: z.number(),
  games: z.number().nonnegative(),
  /** Share of the champion's games, 0 to 1. */
  pickRate: z.number().nullable(),
  recommended: z.boolean(),
});
export type VariantSummaryView = z.infer<typeof variantSummaryViewSchema>;

export const recordViewSchema = z.strictObject({ wins: countSchema, losses: countSchema });
export type RecordView = z.infer<typeof recordViewSchema>;

/** What one import did; drives the status line (D-027, D-052). */
export const importStatusViewSchema = z.strictObject({
  state: z.enum(['idle', 'importing', 'imported', 'changed', 'otherVariant', 'failed']),
  what: z.enum(['both', 'runes', 'spells']).nullable(),
  /** The rune page written, for example *Pickwise · Malphite Tank*. */
  pageName: z.string().nullable(),
});
export type ImportStatusView = z.infer<typeof importStatusViewSchema>;

/** The candidate focused in champ select. */
export const matchupFocusViewSchema = z.strictObject({
  championId: championIdSchema,
  /** The enemy in my role; null while it is unknown. */
  vsChampionId: championIdSchema.nullable(),
  record: recordViewSchema.nullable(),
  note: z.string(),
  /** null while loading (placeholders, D-048). */
  variants: z.array(variantSummaryViewSchema).nullable(),
  selectedVariantKey: z.string().nullable(),
  importStatus: importStatusViewSchema,
});
export type MatchupFocusView = z.infer<typeof matchupFocusViewSchema>;

export const personalListsViewSchema = z.strictObject({
  favorite: z.array(championIdSchema),
  penalized: z.array(championIdSchema),
  hidden: z.array(championIdSchema),
});
export type PersonalListsView = z.infer<typeof personalListsViewSchema>;

/** How the sheet's champion does against an enemy, or with an ally (D-163). */
export const sheetPairViewSchema = z.strictObject({
  role: roleSchema,
  /** null: nobody shows a champion in this role yet. */
  championId: championIdSchema.nullable(),
  /** The sheet champion's side, in percent; null without data. */
  winRate: z.number().nullable(),
  /** Points over or under what both champions' strength predicts; null without data. */
  advantage: z.number().nullable(),
  games: z.number().nonnegative(),
  lowSample: z.boolean(),
  loading: z.boolean(),
});
export type SheetPairView = z.infer<typeof sheetPairViewSchema>;

export const sheetRowViewSchema = z.strictObject({ championId: championIdSchema, winRate: z.number() });
export type SheetRowView = z.infer<typeof sheetRowViewSchema>;

/** The panel that rises when a champion is clicked in a list (D-163). */
export const championSheetViewSchema = z.strictObject({
  championId: championIdSchema,
  badges: z.array(badgeKindSchema),
  /** In my role; null when the tier list does not have it. */
  standing: z.strictObject({ winRate: z.number(), position: countSchema, of: countSchema }).nullable(),
  /** The page of the shown variant, keystone first; empty while loading. */
  runeIds: z.array(runeIdSchema),
  spells: spellPairSchema.nullable(),
  core: z.array(itemIdSchema),
  /** Their team, in lane order. */
  enemies: z.array(sheetPairViewSchema),
  /** My team without me, in lane order. */
  allies: z.array(sheetPairViewSchema),
  /** null while loading. The worst first in `strugglesInto` and `worstWith`. */
  matchups: z
    .strictObject({ goodInto: z.array(sheetRowViewSchema), strugglesInto: z.array(sheetRowViewSchema) })
    .nullable(),
  synergies: z
    .strictObject({ bestWith: z.array(sheetRowViewSchema), worstWith: z.array(sheetRowViewSchema) })
    .nullable(),
});
export type ChampionSheetView = z.infer<typeof championSheetViewSchema>;

export const champSelectViewSchema = z.strictObject({
  enemyTeam: z.array(teamSlotViewSchema),
  myTeam: z.array(teamSlotViewSchema),
  /** The bans of each team so far; null when this queue has no bans. */
  bans: z.strictObject({ enemy: z.array(banViewSchema), ally: z.array(banViewSchema) }).nullable(),
  myRole: roleSchema,
  /** The role my duo plays. */
  duoRole: roleSchema,
  /** The roles I can choose my duo from; only one in the bot lane, where there is no choice (D-117). */
  duoOptions: z.array(roleSchema),
  /** null: the enemy in my role has not picked, so the counters column shows the blind list (D-045). */
  enemyLanerId: championIdSchema.nullable(),
  /** null: my duo has not picked; duos and best picks wait (D-045). */
  myDuoId: championIdSchema.nullable(),
  counterSort: counterSortSchema,
  /** Sort of the blind list; win rate when absent. */
  blindSort: blindSortSchema.optional(),
  counters: z.array(listRowViewSchema),
  blind: z.array(listRowViewSchema),
  duos: z.array(listRowViewSchema),
  best: z.array(bestRowViewSchema),
  /**
   * Nothing cached to show yet: the list is placeholders (D-048). One per question, so the counters do not
   * wait for the duos; best picks need both.
   */
  loading: z.strictObject({ counters: z.boolean(), duos: z.boolean() }),
  focus: matchupFocusViewSchema.nullable(),
  /** null until a champion is clicked. */
  sheet: championSheetViewSchema.nullable(),
  lists: personalListsViewSchema,
  /** I locked my champion: the shell shows *Picks · Build* and the build view opens (D-052). */
  locked: z.boolean(),
});
export type ChampSelectView = z.infer<typeof champSelectViewSchema>;

// ─── Build view after locking (D-052, layout C) ─────────────────────────────────────────────────────

/** First slot of the stat shards in `RuneSelection.runeIds`. */
export const SHARD_SLOT = 6;

export const isShardSlot = (slot: number | undefined): boolean => slot !== undefined && slot >= SHARD_SLOT;

export const runeOptionViewSchema = z.strictObject({
  runeId: runeIdSchema,
  /**
   * The position in `RuneSelection.runeIds` this option competes for, as `RuneOptionStats.slot` in the domain:
   * 0 the keystone, 1–3 the primary rows, 4–5 the secondary picks, 6–8 the shard rows. The same shard can sit
   * in two rows, so shards always carry it. Absent when the source does not say.
   */
  slot: z.int().min(0).max(8).optional(),
  /** Share of the variant's games that take it, 0 to 1. */
  pickRate: z.number(),
  winRate: z.number().nullable(),
});
export type RuneOptionView = z.infer<typeof runeOptionViewSchema>;

export const spellPairViewSchema = z.strictObject({
  spells: spellPairSchema,
  winRate: z.number(),
  pickRate: z.number(),
});
export type SpellPairView = z.infer<typeof spellPairViewSchema>;

/** What a situational item is for, from its own stats (D-128). */
export const itemUseSchema = z.enum([
  'armor',
  'magicResist',
  'crowdControl',
  'antiHeal',
  'healShield',
  'penetration',
  'health',
  'damage',
]);
export type ItemUseDto = z.infer<typeof itemUseSchema>;

export const itemGroupViewSchema = z.strictObject({
  use: itemUseSchema,
  /** The best first. */
  items: z.array(
    z.strictObject({
      itemId: itemIdSchema,
      cost: z.number().nonnegative(),
      /** Win rate impact in points (D-015) and its games; null when no source gives them. */
      impact: z.number().nullable(),
      games: z.number().nullable(),
      /** In game: I carry it. */
      owned: z.boolean(),
    }),
  ),
});
export type ItemGroupView = z.infer<typeof itemGroupViewSchema>;

/** An upgrade of the support quest item, and what it is good for (D-132). */
export const supportUpgradeViewSchema = z.strictObject({
  itemId: itemIdSchema,
  aim: z.enum(['survive', 'protect', 'poke', 'chase', 'focus']),
  /** Its share among the upgrades, 0 to 1; null when no source gives it. */
  share: z.number().min(0).max(1).nullable(),
  /** `next`, in game: the quest is done and it is the most taken. */
  state: z.enum(['next', 'later']),
});
export type SupportUpgradeView = z.infer<typeof supportUpgradeViewSchema>;

/** A jungle companion taken with a build, and what it is good for (D-151). */
export const jungleCompanionViewSchema = z.strictObject({
  itemId: itemIdSchema,
  aim: z.enum(['stick', 'roam', 'shield']),
  /** Its share among the companions taken with the build, 0 to 1. */
  share: z.number().min(0).max(1),
});
export type JungleCompanionView = z.infer<typeof jungleCompanionViewSchema>;

/** Why a variant is recommended, as structured reasons the renderer words (M13). */
export const recommendReasonSchema = z.discriminatedUnion('kind', [
  /** The best win rate among the variants with enough games (D-090). */
  z.strictObject({ kind: z.literal('winRate') }),
  /** No variant has enough games: the most played one. */
  z.strictObject({ kind: z.literal('mostPlayed') }),
]);
export type RecommendReason = z.infer<typeof recommendReasonSchema>;

export const buildVariantViewSchema = z.strictObject({
  ...variantSummaryViewSchema.shape,
  /** Why it is recommended (only the recommended one). */
  reasons: z.array(recommendReasonSchema),
  /** What the variant is for, one line (table or rules, D-055 open); null when there is none. */
  purpose: z.string().nullable(),
  /** What the build's items give (D-055), strongest first; empty when unknown. */
  focus: z.array(z.strictObject({ axis: focusAxisSchema, marks: z.literal([1, 2, 3]) })),
  /** The source's page. */
  recommendedRunes: runeSelectionSchema,
  /** The page with the user's edits applied (D-052); equal to `recommendedRunes` without edits. */
  runes: runeSelectionSchema,
  runeOptions: z.array(runeOptionViewSchema),
  spellPairs: z.array(spellPairViewSchema),
  /** Index in `spellPairs` of the pair chosen for import. */
  selectedSpellPair: z.int().nonnegative(),
  startingItems: z.array(z.strictObject({ itemId: itemIdSchema, count: z.int().positive() })),
  /** The core path in buy order, with costs. */
  core: z.array(z.strictObject({ itemId: itemIdSchema, cost: z.number().nonnegative() })),
  /** The most taken first; empty in other positions. */
  supportUpgrades: z.array(supportUpgradeViewSchema),
  /** The most taken first; empty in other positions. */
  companions: z.array(jungleCompanionViewSchema),
  situational: z.array(itemGroupViewSchema),
  skills: z
    .strictObject({
      maxOrder: z.array(abilitySchema),
      sequence: z.array(abilitySchema),
      winRate: z.number().nullable(),
    })
    .nullable(),
});
export type BuildVariantView = z.infer<typeof buildVariantViewSchema>;

export const threatViewSchema = z.strictObject({
  kind: z.enum(['hardCc', 'healing', 'crit', 'dive', 'poke']),
  championIds: z.array(championIdSchema),
});
export type ThreatView = z.infer<typeof threatViewSchema>;

/** My team's champion of a lane against the enemy's (D-149). */
export const laneMatchupViewSchema = z.strictObject({
  /** My team's side, in percent; null when a pick is missing or no source has the matchup. */
  winRate: z.number().nullable(),
  games: z.number().nonnegative(),
  lowSample: z.boolean(),
  loading: z.boolean(),
});
export type LaneMatchupView = z.infer<typeof laneMatchupViewSchema>;

/** The ranks and region some data really comes from, which may not be the filters in use (D-153). */
export const dataScopeSchema = z.strictObject({ tier: tierSchema, region: regionSchema });
export type DataScope = z.infer<typeof dataScopeSchema>;

/** Shares of damage by kind, 0 to 1. */
export const damageSplitSchema = z.strictObject({
  physical: z.number(),
  magic: z.number(),
  true: z.number(),
});
export type DamageSplitView = z.infer<typeof damageSplitSchema>;

export const buildViewSchema = z.strictObject({
  championId: championIdSchema,
  role: roleSchema,
  /** Champ select timer: *Game starts in 0:31*. null when unknown. */
  finalizationMs: z.number().nonnegative().nullable(),
  vsChampionId: championIdSchema.nullable(),
  partnerChampionId: championIdSchema.nullable(),
  /** Champion IDs in lane order; null for a slot nobody picked. */
  enemyTeam: z.array(championIdSchema.nullable()),
  myTeam: z.array(championIdSchema.nullable()),
  /** In lane order, as the teams. */
  laneMatchups: z.array(laneMatchupViewSchema),
  record: recordViewSchema.nullable(),
  note: z.string(),
  /** Shares of the enemy team's usual damage, 0 to 1; null when unknown. */
  damage: damageSplitSchema.nullable(),
  /** The same for my team, me included. */
  myDamage: damageSplitSchema.nullable(),
  threats: z.array(threatViewSchema),
  /** Empty while loading (D-048). */
  variants: z.array(buildVariantViewSchema),
  /** Where the variants come from; null while loading. */
  scope: dataScopeSchema.nullable(),
  selectedVariantKey: z.string().nullable(),
  loading: z.boolean(),
  importStatus: z.strictObject({ ...importStatusViewSchema.shape, variantKey: z.string().nullable() }),
});
export type BuildView = z.infer<typeof buildViewSchema>;

// ─── Settings view (D-046) ──────────────────────────────────────────────────────────────────────────

const queryKindViewSchema = z.enum(['tierList', 'matchups', 'synergies', 'roleRates', 'builds', 'itemStats']);

/** One of the four checks of a source (D-022): the worst of the latest check of each kind of query. */
const sourceCheckViewSchema = z.strictObject({
  check: z.enum(['format', 'consistency', 'agreement', 'freshness']),
  state: z.enum(['good', 'warning', 'broken', 'unchecked']),
  /** The problem behind a warning or broken state, translated by the renderer. */
  code: z.string().nullable(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  /** The query the state comes from. */
  kind: queryKindViewSchema.nullable(),
  checkedAt: isoDateTimeSchema.nullable(),
  /** How many kinds of query this check ran on. */
  kinds: z.number().int().nonnegative(),
  correlation: z.number().nullable(),
});
export type SourceCheckView = z.infer<typeof sourceCheckViewSchema>;

/** What the source list shows beyond `SourceHealthDto`. */
export const sourceDetailViewSchema = z.strictObject({
  /** One entry per day, oldest first, today last; null for a day without checks. */
  history: z.array(z.enum(['ok', 'warning', 'broken']).nullable()),
  /** Format, consistency, agreement and freshness, in this order. */
  checks: z.array(sourceCheckViewSchema),
  /** A latest request that got no answer (timeout, refusal…); null when every kind answered. */
  failure: z
    .strictObject({ code: z.string(), kind: queryKindViewSchema, checkedAt: isoDateTimeSchema })
    .nullable(),
});
export type SourceDetailView = z.infer<typeof sourceDetailViewSchema>;

/** A matchup note; `myChampionId` null means "any of my champions". */
export const noteViewSchema = z.strictObject({
  myChampionId: championIdSchema.nullable(),
  vsChampionId: championIdSchema,
  text: z.string(),
  updatedAt: isoDateTimeSchema,
});
export type NoteView = z.infer<typeof noteViewSchema>;

/** What the current thresholds do to the data; a line shows only when its number is here. */
export const thresholdCountsViewSchema = z.strictObject({
  hotSupports: countSchema.optional(),
  realCounters: z.strictObject({ count: countSchema, vsChampionId: championIdSchema }).optional(),
  underMinShare: countSchema.optional(),
});
export type ThresholdCountsView = z.infer<typeof thresholdCountsViewSchema>;

/** A monitor the window can move to (D-094). */
export const displayViewSchema = z.strictObject({
  id: z.number(),
  /** The system's name for it; empty when it gives none. */
  label: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  primary: z.boolean(),
  /** The window is on it now. */
  current: z.boolean(),
});
export type DisplayView = z.infer<typeof displayViewSchema>;
