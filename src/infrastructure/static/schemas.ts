import { z } from 'zod';

/**
 * zod schemas for the files Data Dragon and the game client serve (architecture.md M4). They are lenient on
 * purpose: only the fields we read are required, and unknown ones are ignored, so a new field does not
 * break the app. A missing or retyped field we do read does.
 */

// ─── Data Dragon ─────────────────────────────────────────────────────────────────────────────────────

/**
 * `api/versions.json`: newest first, for example `["16.24.1", "16.23.1"]`. The oldest entries of the real file
 * are odd names such as "lolpatch_3.7.8", so only the shape of the list is checked here.
 */
export const versionsSchema = z.array(z.string()).min(1);

export const championFileSchema = z.object({
  data: z.record(
    z.string(),
    z.object({
      /** The file and icon name, such as "MonkeyKing". */
      id: z.string(),
      /** The numeric ID, as a string. */
      key: z.string().regex(/^\d+$/),
      name: z.string(),
      title: z.string(),
      tags: z.array(z.string()).default([]),
    }),
  ),
});

export const championDetailFileSchema = z.object({
  data: z.record(
    z.string(),
    z.object({
      key: z.string().regex(/^\d+$/),
      passive: z.object({ name: z.string(), description: z.string() }),
      /** Q, W, E and R, in that order. */
      spells: z
        .array(
          z.object({
            name: z.string(),
            description: z.string(),
            /** The icon's file; missing in the files cached before the skill order needed it. */
            image: z.object({ full: z.string() }).optional(),
          }),
        )
        .min(4),
    }),
  ),
});

export const itemFileSchema = z.object({
  data: z.record(
    z.string().regex(/^\d+$/),
    z.object({
      name: z.string(),
      description: z.string().default(''),
      gold: z.object({
        base: z.number(),
        total: z.number(),
        sell: z.number(),
        purchasable: z.boolean(),
      }),
      stats: z.record(z.string(), z.number()).default({}),
      tags: z.array(z.string()).default([]),
      from: z.array(z.string()).default([]),
      into: z.array(z.string()).default([]),
    }),
  ),
});

const runeSchema = z.object({
  id: z.number().int(),
  key: z.string(),
  name: z.string(),
  icon: z.string(),
  shortDesc: z.string().default(''),
});

/** `runesReforged.json`: the five trees (stat shards are not in it). */
export const runesFileSchema = z
  .array(
    z.object({
      id: z.number().int(),
      key: z.string(),
      name: z.string(),
      icon: z.string(),
      slots: z.array(z.object({ runes: z.array(runeSchema) })),
    }),
  )
  .min(1);

export const spellsFileSchema = z.object({
  data: z.record(
    z.string(),
    z.object({
      /** The file and icon name, such as "SummonerFlash". */
      id: z.string(),
      key: z.string().regex(/^\d+$/),
      name: z.string(),
      description: z.string().default(''),
      cooldown: z.array(z.number()).default([]),
      modes: z.array(z.string()).default([]),
    }),
  ),
});

// ─── The game client's own game data (/lol-game-data/assets/v1, D-024) ───────────────────────────────

/** `/lol-patch/v1/game-version`: a JSON string such as "16.24.8469498.1234". */
export const clientVersionSchema = z.string().regex(/^\d+\.\d+/);

export const clientChampionsSchema = z.array(
  z.object({
    id: z.number().int(),
    name: z.string(),
    alias: z.string(),
    squarePortraitPath: z.string().default(''),
    roles: z.array(z.string()).default([]),
  }),
);

export const clientItemsSchema = z.array(
  z.object({
    id: z.number().int(),
    name: z.string(),
    description: z.string().default(''),
    from: z.array(z.number().int()).default([]),
    to: z.array(z.number().int()).default([]),
    categories: z.array(z.string()).default([]),
    inStore: z.boolean().default(false),
    price: z.number().default(0),
    priceTotal: z.number().default(0),
    iconPath: z.string().default(''),
  }),
);

export const clientPerksSchema = z.array(
  z.object({
    id: z.number().int(),
    name: z.string(),
    shortDesc: z.string().default(''),
    iconPath: z.string().default(''),
  }),
);

export const clientPerkStylesSchema = z.object({
  styles: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      iconPath: z.string().default(''),
      slots: z.array(z.object({ type: z.string(), perks: z.array(z.number().int()) })),
    }),
  ),
});

export const clientSpellsSchema = z.array(
  z.object({
    id: z.number().int(),
    name: z.string(),
    description: z.string().default(''),
    cooldown: z.number().default(0),
    gameModes: z.array(z.string()).default([]),
    iconPath: z.string().default(''),
  }),
);
