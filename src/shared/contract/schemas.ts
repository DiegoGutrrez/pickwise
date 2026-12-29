import { z } from 'zod';

/**
 * Value schemas shared by the state and the intents. The contract imports nothing from the core
 * (architecture.md section 3), so these mirror the domain types.
 */

export const championIdSchema = z.int().nonnegative();
export const itemIdSchema = z.int().nonnegative();
export const runeIdSchema = z.int().nonnegative();
export const spellIdSchema = z.int().nonnegative();
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const roleSchema = z.enum(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']);
export const sourceIdSchema = z.enum(['blitz', 'lolalytics', 'opgg']);
export const tierSchema = z.enum([
  'ALL',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM_PLUS',
  'EMERALD_PLUS',
  'DIAMOND_PLUS',
  'MASTER_PLUS',
]);
export const regionSchema = z.enum(['WORLD', 'EUW', 'EUNE', 'NA', 'KR']);
export const phaseSchema = z.enum([
  'idle',
  'lobby',
  'matchmaking',
  'readyCheck',
  'champSelect',
  'inGame',
  'postGame',
]);
export const clientStatusSchema = z.enum(['disconnected', 'connecting', 'connected']);
export const interfaceSizeSchema = z.union([
  z.literal(90),
  z.literal(100),
  z.literal(110),
  z.literal(125),
  z.literal(150),
]);
export const counterSortSchema = z.enum(['winRate', 'realCounter']);
export const blindSortSchema = z.enum(['winRate', 'pickRate', 'personal']);
export const focusAxisSchema = z.enum([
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
export const championListSchema = z.enum(['hidden', 'penalized', 'favorite']);
export const healthStatusSchema = z.enum(['ok', 'warning', 'broken', 'blocked']);

export const runeSelectionSchema = z.strictObject({
  primaryStyleId: z.int().nonnegative(),
  subStyleId: z.int().nonnegative(),
  runeIds: z.array(runeIdSchema).max(9),
});

const rectSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

const windowPlacementSchema = z.strictObject({
  displayId: z.number(),
  bounds: rectSchema,
  maximized: z.boolean(),
});

const patchSchema = z.string().regex(/^\d+\.\d+$/);

const settingsSections = {
  filters: z.strictObject({
    tier: z.union([z.literal('fromRank'), tierSchema]),
    region: regionSchema,
    /** null follows the current patch. */
    patch: patchSchema.nullable(),
  }),
  seen: z.strictObject({ patch: patchSchema.nullable() }),
  duos: z.strictObject({
    TOP: z.enum(['JUNGLE', 'MIDDLE']),
    JUNGLE: z.enum(['TOP', 'MIDDLE']),
    MIDDLE: z.enum(['TOP', 'JUNGLE']),
  }),
  sources: z.strictObject({
    combine: z.boolean(),
    order: z
      .array(sourceIdSchema)
      .length(3)
      .refine((order) => new Set(order).size === order.length, 'Each source must appear once'),
    enabled: z.record(sourceIdSchema, z.boolean()),
  }),
  thresholds: z.strictObject({
    hotBaseWr: z.number().min(40).max(70),
    counterDelta: z.number().min(0).max(20),
    minSharePct: z.number().min(0).max(5),
  }),
  display: z.strictObject({
    badgeStyle: z.enum(['words', 'icons']),
    rowsPerList: z.int().min(3).max(25),
    counterSort: counterSortSchema,
    showHidden: z.boolean(),
  }),
  personal: z.strictObject({ comfortPicks: z.boolean() }),
  experimental: z.strictObject({ twoVsTwo: z.boolean(), importOnLockIn: z.boolean() }),
  build: z.strictObject({ flashKey: z.enum(['D', 'F']) }),
  sounds: z.strictObject({ objectives: z.boolean(), volume: z.int().min(0).max(100) }),
  window: z.strictObject({
    interfaceSize: interfaceSizeSchema,
    placement: windowPlacementSchema.nullable(),
  }),
  language: z.literal('en'),
  client: z.strictObject({ lockfilePath: z.string().min(1).max(1024).nullable() }),
};

/** The user's settings (domain `Settings`). */
export const settingsSchema = z.strictObject(settingsSections);
export type SettingsDto = z.infer<typeof settingsSchema>;

/** A settings change (domain `SettingsPatch`): any section, each one partial. */
export const settingsPatchSchema = z.strictObject({
  filters: settingsSections.filters.partial().optional(),
  seen: settingsSections.seen.partial().optional(),
  duos: settingsSections.duos.partial().optional(),
  sources: settingsSections.sources.partial().optional(),
  thresholds: settingsSections.thresholds.partial().optional(),
  display: settingsSections.display.partial().optional(),
  personal: settingsSections.personal.partial().optional(),
  experimental: settingsSections.experimental.partial().optional(),
  build: settingsSections.build.partial().optional(),
  sounds: settingsSections.sounds.partial().optional(),
  window: settingsSections.window.partial().optional(),
  language: settingsSections.language.optional(),
  client: settingsSections.client.partial().optional(),
});
export type SettingsPatchDto = z.infer<typeof settingsPatchSchema>;
