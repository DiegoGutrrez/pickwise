import { z } from 'zod';
import { championIdSchema, itemIdSchema, runeIdSchema, spellIdSchema } from './schemas';
import { abilitySchema } from './view-models';

/** An icon URL on the asset protocol, for example `pickwise-asset://champion/111` (M4). */
const assetUrlSchema = z.string().startsWith('pickwise-asset://');

/** Keys are IDs: JSON turns them into strings, and a number still indexes them. */
const byId = <T extends z.ZodType>(value: T) => z.record(z.string().regex(/^\d+$/), value);

/** A rune tree as the client draws it: slot 0 is the keystones, slots 1 to 3 the minor runes. */
export const runeTreeViewSchema = z.strictObject({
  id: z.int().nonnegative(),
  slots: z.array(z.array(runeIdSchema)),
});
export type RuneTreeView = z.infer<typeof runeTreeViewSchema>;

/**
 * Names and icons in one locale, sent to the renderer once per patch and locale (M4, M12). The renderer
 * draws IDs and looks their names up here. The optional fields are missing when only the
 * game client's own data was available: the views then draw without them.
 */
export const staticBundleSchema = z.strictObject({
  patch: z.string(),
  locale: z.string(),
  champions: z.array(
    z.strictObject({ id: championIdSchema, key: z.string(), name: z.string(), icon: assetUrlSchema }),
  ),
  items: z.array(z.strictObject({ id: itemIdSchema, name: z.string(), icon: assetUrlSchema })),
  runes: z.array(z.strictObject({ id: runeIdSchema, name: z.string(), icon: assetUrlSchema })),
  spells: z.array(z.strictObject({ id: spellIdSchema, name: z.string(), icon: assetUrlSchema })),
  runeTrees: z.array(runeTreeViewSchema).optional(),
  /** The three rows of stat shards, in client order. */
  statShards: z.tuple([z.array(runeIdSchema), z.array(runeIdSchema), z.array(runeIdSchema)]).optional(),
  /** Short rune and shard descriptions for the tooltip, by ID. */
  runeText: byId(z.string()).optional(),
  /** Champion abilities: icon and name per key, for the skill order. */
  abilities: byId(
    z.partialRecord(abilitySchema, z.strictObject({ name: z.string(), icon: assetUrlSchema })),
  ).optional(),
  /** Item costs, by ID. */
  itemCost: byId(z.number().nonnegative()).optional(),
});

export type StaticBundle = z.infer<typeof staticBundleSchema>;
