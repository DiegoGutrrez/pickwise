import type {
  ChampionAbilities,
  ChampionInfo,
  ItemInfo,
  RuneInfo,
  RuneTree,
  SpellInfo,
} from '../../core/domain/types';
import type { z } from 'zod';
import type {
  championDetailFileSchema,
  championFileSchema,
  clientChampionsSchema,
  clientItemsSchema,
  clientPerksSchema,
  clientPerkStylesSchema,
  clientSpellsSchema,
  itemFileSchema,
  runesFileSchema,
  spellsFileSchema,
} from './schemas';

/** A dataset as the adapter keeps it: the domain value plus where to find each icon. */
export interface Dataset<T> {
  value: T;
  /** Icon locations by ID, relative to the Data Dragon CDN (`cdn/<version>/img/…` or `cdn/img/…`). */
  icons: Map<number, IconSource>;
}

/** Where an icon can be downloaded from. */
export interface IconSource {
  /** Path under `https://ddragon.leagueoflegends.com/cdn/`, with `{version}` standing for the version. */
  ddragon?: string;
  /** Path under CommunityDragon's `latest` folder. */
  communityDragon?: string;
  /** Path on the game client (`/lol-game-data/assets/...`). */
  client?: string;
}

// ─── Data Dragon ─────────────────────────────────────────────────────────────────────────────────────

export function mapDdragonChampions(file: z.output<typeof championFileSchema>): Dataset<ChampionInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = Object.values(file.data)
    .map((champion): ChampionInfo => {
      const id = Number(champion.key);
      icons.set(id, { ddragon: `{version}/img/champion/${champion.id}.png` });
      return { id, key: champion.id, name: champion.name, title: champion.title, tags: champion.tags };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

const ABILITY_SLOTS = ['Q', 'W', 'E', 'R'] as const;

export function mapDdragonAbilities(
  championId: number,
  file: z.output<typeof championDetailFileSchema>,
): ChampionAbilities {
  const champion = Object.values(file.data).find((entry) => Number(entry.key) === championId);
  if (!champion) throw new Error(`Champion ${championId} is not in its Data Dragon file`);
  return {
    championId,
    abilities: [
      { slot: 'P', name: champion.passive.name, description: champion.passive.description },
      ...ABILITY_SLOTS.map((slot, index) => {
        const spell = champion.spells[index];
        if (!spell) throw new Error(`Champion ${championId} has no ability ${slot}`);
        return { slot, name: spell.name, description: spell.description };
      }),
    ],
  };
}

/** `pickwise-asset://ability/<id>`: the champion's ID and the place of the key in Q, W, E, R. */
export const abilityAssetId = (championId: number, index: number): number => championId * 10 + index;

export type AbilityNames = Partial<Record<'Q' | 'W' | 'E' | 'R', string>>;

/** The names and icons of every champion's Q, W, E and R, from `championFull.json`. */
export function mapDdragonAbilityNames(
  file: z.output<typeof championDetailFileSchema>,
): Dataset<{ championId: number; names: AbilityNames }[]> {
  const icons = new Map<number, IconSource>();
  const value = Object.values(file.data).map((champion) => {
    const championId = Number(champion.key);
    const names: AbilityNames = {};
    ABILITY_SLOTS.forEach((slot, index) => {
      const spell = champion.spells[index];
      if (!spell?.image) return;
      names[slot] = spell.name;
      icons.set(abilityAssetId(championId, index), { ddragon: `{version}/img/spell/${spell.image.full}` });
    });
    return { championId, names };
  });
  return { value, icons };
}

/**
 * Data Dragon's item stats miss several that the description states. The build focus (D-055, D-090) needs
 * them, so they are read from the stats block of the English text: percentages as whole numbers (8 is 8%).
 */
const TEXT_STATS: Readonly<Record<string, string>> = {
  'heal and shield power %': 'HealAndShieldPower',
  'ability haste': 'AbilityHaste',
  lethality: 'Lethality',
  'armor penetration %': 'ArmorPenetrationPercent',
  'magic penetration': 'MagicPenetration',
  'magic penetration %': 'MagicPenetrationPercent',
  'omnivamp %': 'Omnivamp',
  'critical strike damage %': 'CriticalStrikeDamage',
  'tenacity %': 'Tenacity',
};

export function textStats(description: string): Record<string, number> {
  const stats: Record<string, number> = {};
  const block = /<stats>(.*?)<\/stats>/is.exec(description)?.[1] ?? '';
  for (const [, value, inside, outside, name] of block.matchAll(
    /<attention>\s*(\d+(?:\.\d+)?)\s*(%?)\s*<\/attention>\s*(%?)\s*([^<]+)/gi,
  )) {
    const key = TEXT_STATS[`${(name ?? '').trim().toLowerCase()}${inside || outside ? ' %' : ''}`];
    if (key !== undefined) stats[key] = Number(value);
  }
  return stats;
}

export function mapDdragonItems(file: z.output<typeof itemFileSchema>): Dataset<ItemInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = Object.entries(file.data)
    .map(([key, item]): ItemInfo => {
      const id = Number(key);
      icons.set(id, { ddragon: `{version}/img/item/${id}.png` });
      const stats = { ...textStats(item.description), ...item.stats };
      return {
        id,
        name: item.name,
        description: item.description,
        gold: item.gold,
        stats,
        tags: item.tags,
        from: item.from.map(Number),
        into: item.into.map(Number),
      };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

/**
 * The stat shards are not in `runesReforged.json`, so they are written here with the IDs the League client
 * takes in a rune page. Three rows of three, as in the game since the 2024 rune update. Data Dragon serves
 * their icons.
 */
export const SHARD_TREE_ID = 5000;
const SHARD_ROWS: { id: number; key: string; name: string; shortDesc: string; icon: string }[][] = [
  [
    {
      id: 5008,
      key: 'AdaptiveForce',
      name: 'Adaptive Force',
      shortDesc: '+9 Adaptive Force',
      icon: 'StatModsAdaptiveForceIcon.png',
    },
    {
      id: 5005,
      key: 'AttackSpeed',
      name: 'Attack Speed',
      shortDesc: '+10% Attack Speed',
      icon: 'StatModsAttackSpeedIcon.png',
    },
    {
      id: 5007,
      key: 'AbilityHaste',
      name: 'Ability Haste',
      shortDesc: '+8 Ability Haste',
      icon: 'StatModsCDRScalingIcon.png',
    },
  ],
  [
    {
      id: 5008,
      key: 'AdaptiveForce',
      name: 'Adaptive Force',
      shortDesc: '+9 Adaptive Force',
      icon: 'StatModsAdaptiveForceIcon.png',
    },
    {
      id: 5010,
      key: 'MoveSpeed',
      name: 'Move Speed',
      shortDesc: '+2% Move Speed',
      icon: 'StatModsMovementSpeedIcon.png',
    },
    {
      id: 5001,
      key: 'HealthScaling',
      name: 'Health Scaling',
      shortDesc: '+10-180 Health (by level)',
      icon: 'StatModsHealthScalingIcon.png',
    },
  ],
  [
    { id: 5011, key: 'Health', name: 'Health', shortDesc: '+65 Health', icon: 'StatModsHealthPlusIcon.png' },
    {
      id: 5013,
      key: 'Tenacity',
      name: 'Tenacity and Slow Resist',
      shortDesc: '+10% Tenacity and Slow Resist',
      icon: 'StatModsTenacityIcon.png',
    },
    {
      id: 5001,
      key: 'HealthScaling',
      name: 'Health Scaling',
      shortDesc: '+10-180 Health (by level)',
      icon: 'StatModsHealthScalingIcon.png',
    },
  ],
];

function shardTree(): { tree: RuneTree; icons: Map<number, IconSource> } {
  const icons = new Map<number, IconSource>();
  const slots: RuneInfo[][] = SHARD_ROWS.map((row) =>
    row.map((shard) => {
      icons.set(shard.id, { ddragon: `img/perk-images/StatMods/${shard.icon}` });
      return { id: shard.id, key: shard.key, name: shard.name, shortDesc: shard.shortDesc };
    }),
  );
  return {
    tree: { id: SHARD_TREE_ID, key: 'StatMods', name: 'Stat Shards', isShards: true, slots },
    icons,
  };
}

/** The five trees plus the stat shards. Icons are keyed by rune ID and tree ID (they never collide). */
export function mapDdragonRunes(file: z.output<typeof runesFileSchema>): Dataset<RuneTree[]> {
  const icons = new Map<number, IconSource>();
  const trees = file.map((tree): RuneTree => {
    icons.set(tree.id, { ddragon: `img/${tree.icon}` });
    return {
      id: tree.id,
      key: tree.key,
      name: tree.name,
      isShards: false,
      slots: tree.slots.map((slot) =>
        slot.runes.map((rune): RuneInfo => {
          icons.set(rune.id, { ddragon: `img/${rune.icon}` });
          return { id: rune.id, key: rune.key, name: rune.name, shortDesc: rune.shortDesc };
        }),
      ),
    };
  });
  const shards = shardTree();
  for (const [id, icon] of shards.icons) icons.set(id, icon);
  return { value: [...trees, shards.tree], icons };
}

/** The tier filter's crests (D-083); an asset ID is the place in this list. Data Dragon does not have them. */
// New names go at the end: the cache on disk is keyed by the place in the list.
export const CREST_NAMES = [
  'unranked',
  'platinum',
  'emerald',
  'diamond',
  'master',
  'iron',
  'bronze',
  'silver',
  'gold',
  'grandmaster',
  'challenger',
] as const;

export const crestIcon = (id: number): IconSource | undefined =>
  CREST_NAMES[id] && {
    communityDragon: `plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${CREST_NAMES[id]}.svg`,
  };

export function mapDdragonSpells(file: z.output<typeof spellsFileSchema>): Dataset<SpellInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = Object.values(file.data)
    .map((spell): SpellInfo => {
      const id = Number(spell.key);
      icons.set(id, { ddragon: `{version}/img/spell/${spell.id}.png` });
      return {
        id,
        key: spell.id,
        name: spell.name,
        description: spell.description,
        cooldownS: spell.cooldown[0] ?? 0,
        modes: spell.modes,
      };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

// ─── The game client's own data (fallback, D-024) ────────────────────────────────────────────────────
// Thinner than Data Dragon: no titles, no item stats, no ability texts. Good enough to name and draw
// things when Data Dragon cannot be reached and nothing is cached.

export function mapClientChampions(file: z.output<typeof clientChampionsSchema>): Dataset<ChampionInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = file
    .filter((champion) => champion.id > 0) // -1 is the "no champion" placeholder
    .map((champion): ChampionInfo => {
      icons.set(champion.id, { client: champion.squarePortraitPath });
      return {
        id: champion.id,
        key: champion.alias,
        name: champion.name,
        title: '',
        tags: champion.roles.map(titleCase),
      };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

export function mapClientItems(file: z.output<typeof clientItemsSchema>): Dataset<ItemInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = file
    .map((item): ItemInfo => {
      icons.set(item.id, { client: item.iconPath });
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        gold: {
          base: item.price,
          total: item.priceTotal,
          sell: Math.floor(item.priceTotal * 0.7),
          purchasable: item.inStore,
        },
        stats: {},
        tags: item.categories,
        from: item.from,
        into: item.to,
      };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

export function mapClientSpells(file: z.output<typeof clientSpellsSchema>): Dataset<SpellInfo[]> {
  const icons = new Map<number, IconSource>();
  const value = file
    .map((spell): SpellInfo => {
      icons.set(spell.id, { client: spell.iconPath });
      return {
        id: spell.id,
        key: String(spell.id),
        name: spell.name,
        description: spell.description,
        cooldownS: spell.cooldown,
        modes: spell.gameModes,
      };
    })
    .sort((a, b) => a.id - b.id);
  return { value, icons };
}

/** The client lists perks and styles in two files; this builds the same trees Data Dragon gives. */
export function mapClientRunes(
  perks: z.output<typeof clientPerksSchema>,
  styles: z.output<typeof clientPerkStylesSchema>,
): Dataset<RuneTree[]> {
  const icons = new Map<number, IconSource>();
  const perkById = new Map(perks.map((perk) => [perk.id, perk]));
  const trees: RuneTree[] = [];
  for (const style of styles.styles) {
    icons.set(style.id, { client: style.iconPath });
    const slots = style.slots
      // The "kStatMod" row of each style are the shards, which the fixed shard tree replaces.
      .filter((slot) => !/statmod/i.test(slot.type))
      .map((slot) =>
        slot.perks.flatMap((perkId): RuneInfo[] => {
          const perk = perkById.get(perkId);
          if (!perk) return [];
          icons.set(perk.id, { client: perk.iconPath });
          return [{ id: perk.id, key: String(perk.id), name: perk.name, shortDesc: perk.shortDesc }];
        }),
      )
      .filter((slot) => slot.length > 0);
    trees.push({
      id: style.id,
      key: style.name.replace(/\s+/g, ''),
      name: style.name,
      isShards: false,
      slots,
    });
  }
  const shards = shardTree();
  // The shards' icons come from Data Dragon only; a client-only start shows them without an icon.
  for (const [id] of shards.icons) icons.set(id, {});
  return { value: [...trees, shards.tree], icons };
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** The ranked emblems of *Your rank* (idle view), served like the crests (D-083). */
export const EMBLEM_NAMES = [
  'iron',
  'bronze',
  'silver',
  'gold',
  'platinum',
  'emerald',
  'diamond',
  'master',
  'grandmaster',
  'challenger',
] as const;

export const emblemIcon = (id: number): IconSource | undefined =>
  EMBLEM_NAMES[id] && {
    communityDragon: `plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/emblem-${EMBLEM_NAMES[id]}.png`,
  };

/** The game art of the idle view's stats: pings and HUD glyphs, as in the prototype. */
const PINGS = 'game/assets/ux/minimap/pings';
const STAT_PATHS = {
  vision: `${PINGS}/need_ward.png`,
  control: `${PINGS}/area_is_warded_new_gray.png`,
  cleared: `${PINGS}/cleared.png`,
  kp: `${PINGS}/all_in.png`,
  deaths: `${PINGS}/retreat.png`,
  gold: 'game/assets/ux/floatingtext/goldicon.png',
  damage: 'game/assets/ux/floatingtext/criticon.png',
  cs: 'plugins/rcp-fe-lol-match-history/global/default/icon_minions.png',
  dragon: 'game/assets/ux/scoreboard/_dragon.png',
  herald: 'game/assets/ux/scoreboard/_riftherald.png',
  turret: `${PINGS}/push.png`,
  /* The minimap icons of the in-game view's objectives. */
  objDragon: 'game/assets/ux/minimap/icons/dragon.png',
  objBaron: 'game/assets/ux/minimap/icons/baron.png',
  objHerald: 'game/assets/ux/minimap/icons/riftherald.png',
  objGrubs: 'game/assets/ux/minimap/icons/grub.png',
  objTower: 'plugins/rcp-fe-lol-match-history/global/default/tower-100.png',
} as const;
export const STAT_ICON_NAMES = Object.keys(STAT_PATHS) as (keyof typeof STAT_PATHS)[];

export const statIcon = (id: number): IconSource | undefined => {
  const name = STAT_ICON_NAMES[id];
  return name && { communityDragon: STAT_PATHS[name] };
};

/** The assets that go by name, and their lists. */
export const NAMED_ASSETS: Partial<Record<string, readonly string[]>> = {
  crest: CREST_NAMES,
  emblem: EMBLEM_NAMES,
  stat: STAT_ICON_NAMES,
};
