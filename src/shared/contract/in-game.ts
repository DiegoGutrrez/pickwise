/*
 * The in-game view's model (in-game-design.md, D-054): IDs and raw numbers only; the renderer names and
 * formats. No player names or Riot IDs.
 */
import { z } from 'zod';
import {
  championIdSchema,
  itemIdSchema,
  regionSchema,
  roleSchema,
  runeIdSchema,
  tierSchema,
} from './schemas';
import {
  abilitySchema,
  damageSplitSchema,
  dataScopeSchema,
  itemGroupViewSchema,
  jungleCompanionViewSchema,
  supportUpgradeViewSchema,
} from './view-models';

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
export const needKindSchema = z.enum([
  'ad',
  'ap',
  'attacks',
  'crit',
  'heal',
  'shields',
  'tanks',
  'burst',
  'dive',
  'cc',
  'carry',
  'mages',
]);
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
  focus: z.array(z.strictObject({ axis: focusAxisSchema, marks: z.literal([1, 2, 3]) })),
  /** null when no source gives it. */
  byGameLength: z.strictObject({ short: lengthSchema, mid: lengthSchema, long: lengthSchema }).nullable(),
});
export type InGameBuildView = z.infer<typeof inGameBuildSchema>;

/** The enemy ahead of the rest behind a need. */
const becauseSchema = z.strictObject({ championId: championIdSchema, kills: count, deaths: count });

const slotOptionSchema = z.strictObject({
  itemId: itemIdSchema,
  winRate: rate,
  pickRate: rate,
  /** The item of this place in my order: bought, or the next of the build. */
  own: z.boolean(),
  /** The later place my order gives this item, when it is one of its items. */
  laterSlot: z.int().positive().nullable(),
  /** The source has no figures for this place: a situational item of the build, with its general win rate. */
  situational: z.boolean(),
  /** The one to buy in this place: the build's own, or another with strong reasons (D-144). */
  recommended: z.boolean(),
  /** What this game asks for and the recommended item answers. */
  use: needKindSchema.nullable(),
  /** The fed enemy it is for; null when it is for their whole team. */
  because: becauseSchema.nullable(),
  /** What it gains or loses in this game against an ordinary one, in points (D-145); null without a game. */
  gamePoints: rate,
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
  /** The upgrades of the support quest item, the most taken first; empty in other positions and
   * once I have taken one. */
  upgrades: z.array(supportUpgradeViewSchema),
  /** The jungle companions to start with; empty in other positions and once the start is over (D-151). */
  companions: z.array(jungleCompanionViewSchema),
  core: z.strictObject({
    items: z.array(
      z.strictObject({
        itemId: itemIdSchema,
        state: z.enum(['bought', 'next', 'later']),
        /** Boots this game asks for in place of the build's `insteadOf`, and why (D-145). */
        use: needKindSchema.nullable(),
        because: becauseSchema.nullable(),
        insteadOf: itemIdSchema.nullable(),
      }),
    ),
    winRate: rate,
  }),
  slots: z.array(
    z.strictObject({
      slot: z.int().positive(),
      /** `next`: the core is done and this is the place to fill. */
      state: z.enum(['bought', 'next', 'later']),
      options: z.array(slotOptionSchema),
    }),
  ),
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
  /** `score`: kills, shown against the deaths. */
  unit: z.enum(['itemGold', 'assists', 'kills', 'score']),
  deaths: count,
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
      /** `game`: better than the build's own in this game, for no single reason. */
      reason: z.enum(['start', 'quest', 'build', 'choice', 'game', ...needKindSchema.options]),
      champions: z.array(evidenceSchema),
    })
    .nullable(),
  /** The share of the enemies' damage that is magic, 0 to 1: an estimate from their items (D-139). */
  magicShare: rate,
  /** The ally some reasons are about: the strongest one, or my bot lane partner until there is one. */
  partnerId: championIdSchema.nullable(),
  /** The next item of my build, when *Buy next* is something else. */
  buildNext: z.strictObject({ itemId: itemIdSchema, cost: count }).nullable(),
  /** Only for a support (D-152). */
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

export const objectiveKindSchema = z.enum(['dragon', 'elder', 'baron', 'grubs', 'herald']);
export type ObjectiveKindDto = z.infer<typeof objectiveKindSchema>;

/** What a team usually deals, from its champions alone, and who deals it, the most first (D-158). */
const teamDamageSchema = z.strictObject({
  split: damageSplitSchema,
  champions: z.array(
    z.strictObject({ championId: championIdSchema.nullable(), share: z.number(), split: damageSplitSchema }),
  ),
});
export type TeamDamageView = z.infer<typeof teamDamageSchema>;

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
  /** Empty in the modes whose times are not known (D-157). */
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
  /** null for a team without players, and until the game answers. */
  damage: z.strictObject({ ours: teamDamageSchema.nullable(), theirs: teamDamageSchema.nullable() }),
});
export type InGameBoardView = z.infer<typeof inGameBoardSchema>;

export const inGameViewSchema = z.strictObject({
  /** null until the game answers (loading screen). */
  gameTimeS: z.number().nonnegative().nullable(),
  /** The live data stopped: the last reading is shown. */
  paused: z.boolean(),
  /** null until I know it (app started during the loading screen). */
  championId: championIdSchema.nullable(),
  /** What the builds are about: my position, and the ranks and region their source really has. */
  scope: z.strictObject({ role: roleSchema, tier: tierSchema, region: regionSchema }).nullable(),
  /** The same for the win rate impact of the items; null until they are here. */
  itemScope: dataScopeSchema.nullable(),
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
