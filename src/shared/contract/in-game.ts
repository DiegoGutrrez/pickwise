/*
 * The in-game view's model (in-game-design.md, D-054): IDs and raw numbers only; the renderer names and
 * formats. No player names or Riot IDs.
 */
import { z } from 'zod';
import { championIdSchema, itemIdSchema, roleSchema, runeIdSchema } from './schemas';
import { abilitySchema, itemGroupViewSchema, supportUpgradeViewSchema } from './view-models';

const count = z.int().nonnegative();
const rate = z.number().nullable();
const focusAxisSchema = z.enum([
  'physicalDamage',
  'magicDamage',
  'attackSpeed',
  'crit',
  'penetration',
  'durability',
  'healShield',
  'lifeSteal',
  'abilityHaste',
]);
export const needKindSchema = z.enum(['heal', 'burst', 'dive', 'cc', 'carry', 'engage', 'damage']);
export type NeedKindDto = z.infer<typeof needKindSchema>;

const lengthSchema = z.strictObject({ winRate: z.number(), games: z.number().nonnegative() });

export const inGameBuildSchema = z.strictObject({
  key: z.string(),
  /** The source's name; null shows the keystone's. */
  name: z.string().nullable(),
  keystoneId: runeIdSchema,
  signatureItemId: itemIdSchema.nullable(),
  winRate: z.number(),
  games: z.number().nonnegative(),
  pickRate: rate,
  recommended: z.boolean(),
  /** Its items include one this game asks for. */
  fits: z.boolean(),
  focus: z.array(z.strictObject({ axis: focusAxisSchema, marks: z.literal([1, 2, 3]) })),
  /** null when no source gives it. */
  byGameLength: z.strictObject({ short: lengthSchema, mid: lengthSchema, long: lengthSchema }).nullable(),
});
export type InGameBuildView = z.infer<typeof inGameBuildSchema>;

const slotOptionSchema = z.strictObject({
  itemId: itemIdSchema,
  winRate: rate,
  pickRate: rate,
  /** The build's own item of this slot. */
  own: z.boolean(),
  /** What the item is for, when the rules know it. */
  use: needKindSchema.nullable(),
  /** This game asks for it. */
  asked: z.boolean(),
  bought: z.boolean(),
  /** It is the next item of the build. */
  next: z.boolean(),
});

/** The item order of the selected build, against what I carry. */
export const inGamePlanSchema = z.strictObject({
  start: z.strictObject({
    items: z.array(z.strictObject({ itemId: itemIdSchema, count: z.int().positive() })),
    winRate: rate,
    bought: z.boolean(),
  }),
  /** The upgrades of the support quest item, the most taken first; empty in other positions. */
  upgrades: z.array(supportUpgradeViewSchema),
  core: z.strictObject({
    items: z.array(z.strictObject({ itemId: itemIdSchema, state: z.enum(['bought', 'next', 'later']) })),
    winRate: rate,
  }),
  slots: z.array(z.strictObject({ slot: z.int().positive(), options: z.array(slotOptionSchema) })),
  bought: count,
  total: count,
  goldToFinish: count,
  /** Full items I carry that the build does not have. */
  offPath: z.array(itemIdSchema),
});
export type InGamePlanView = z.infer<typeof inGamePlanSchema>;

export const inGameSkillsSchema = z.strictObject({
  orders: z.array(
    z.strictObject({ maxOrder: z.array(abilitySchema), winRate: rate, games: z.number().nonnegative() }),
  ),
  selected: count,
  /** The selected order, level by level. */
  sequence: z.array(abilitySchema),
  /** The points I have spent. */
  done: count,
});
export type InGameSkillsView = z.infer<typeof inGameSkillsSchema>;

/** A champion behind a recommendation, with the figure that shows why. */
const evidenceSchema = z.strictObject({
  championId: championIdSchema,
  value: count,
  unit: z.enum(['itemGold', 'assists', 'kills']),
  /** Place among their team by item gold; null for other units. */
  rank: z.int().positive().nullable(),
});
export type EvidenceView = z.infer<typeof evidenceSchema>;

export const inGameAdviceSchema = z.strictObject({
  next: z
    .strictObject({
      itemId: itemIdSchema,
      cost: count,
      /** Win rate impact in points (D-015). */
      impact: rate,
      games: z.number().nullable(),
      reason: z.enum(['start', 'quest', 'build', 'choice', ...needKindSchema.options]),
      champions: z.array(evidenceSchema),
    })
    .nullable(),
  /** My bot lane partner, named in some reasons. */
  partnerId: championIdSchema.nullable(),
  /** The next item of my build, when *Buy next* is something else. */
  buildNext: z.strictObject({ itemId: itemIdSchema, cost: count }).nullable(),
  noControlWard: z.boolean(),
  situational: z.array(
    z.strictObject({
      itemId: itemIdSchema,
      need: needKindSchema,
      impact: rate,
      games: z.number().nullable(),
      cost: count,
      championIds: z.array(championIdSchema),
      /** It is the item in *Buy next*. */
      selected: z.boolean(),
    }),
  ),
  /** The build with most of the items this game asks for; null when this game asks for nothing. */
  fits: z
    .strictObject({
      key: z.string(),
      /** The asked items that build has, and the ones mine has. */
      items: z.array(itemIdSchema),
      ownItems: z.array(itemIdSchema),
      total: count,
      /** No build has more of them than mine. */
      followed: z.boolean(),
      championIds: z.array(championIdSchema),
    })
    .nullable(),
});
export type InGameAdviceView = z.infer<typeof inGameAdviceSchema>;

export const objectiveKindSchema = z.enum(['dragon', 'elder', 'baron', 'herald']);

export const inGameBoardSchema = z.strictObject({
  lanes: z.array(
    z.strictObject({
      role: roleSchema,
      mine: championIdSchema.nullable(),
      theirs: championIdSchema.nullable(),
      mineGold: count,
      theirGold: count,
      isMe: z.boolean(),
    }),
  ),
  /** Team gold difference over the game, as far as Pickwise has watched it. */
  history: z.array(z.strictObject({ timeS: z.number(), difference: z.number() })),
  marks: z.array(
    z.strictObject({
      timeS: z.number(),
      kind: z.enum(['dragon', 'elder', 'baron', 'herald', 'grubs', 'turret', 'inhibitor']),
      ours: z.boolean(),
    }),
  ),
  objectives: z.array(
    z.strictObject({
      kind: objectiveKindSchema,
      /** Seconds until it spawns and the game time then; null when it does not come back. */
      inS: count.nullable(),
      atS: count.nullable(),
      taken: z.strictObject({ timeS: z.number(), ours: z.boolean() }).nullable(),
      /** Dragons of each team. */
      souls: z.strictObject({ ours: count, theirs: count }).nullable(),
    }),
  ),
});
export type InGameBoardView = z.infer<typeof inGameBoardSchema>;

export const inGameViewSchema = z.strictObject({
  /** null until the game answers (loading screen). */
  gameTimeS: z.number().nonnegative().nullable(),
  /** The live data stopped: the last reading is shown. */
  paused: z.boolean(),
  /** null until I know it (app started during the loading screen). */
  championId: championIdSchema.nullable(),
  /** The builds are still on their way. */
  loading: z.boolean(),
  builds: z.array(inGameBuildSchema),
  selectedBuildKey: z.string().nullable(),
  plan: inGamePlanSchema.nullable(),
  skills: inGameSkillsSchema.nullable(),
  advice: inGameAdviceSchema.nullable(),
  /** The champion's situational items by what they are for, the same every game (D-128). */
  itemGroups: z.array(itemGroupViewSchema),
  board: inGameBoardSchema.nullable(),
});
export type InGameView = z.infer<typeof inGameViewSchema>;
