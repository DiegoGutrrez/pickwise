import type { z } from 'zod';
import type { Logger, StaticDataPort } from '../../core/application/ports';
import type {
  ChampionAbilities,
  ChampionId,
  ChampionInfo,
  ItemInfo,
  Locale,
  RuneTree,
  SpellInfo,
} from '../../core/domain/types';
import type { StaticBundle } from '../../shared/contract';
import type { FetchLike } from '../sources/common';
import { assetUrl, createAssetStore, type AssetKind, type AssetStore } from './assets';
import { createDiskCache, type DiskCache } from './disk-cache';
import { StaticDataError } from './errors';
import { COMMUNITY_DRAGON_URL, createDdragonHttp, parseStatic, type DdragonHttp } from './http';
import {
  mapClientChampions,
  mapClientItems,
  mapClientRunes,
  mapClientSpells,
  abilityAssetId,
  crestIcon,
  emblemIcon,
  statIcon,
  mapDdragonAbilities,
  mapDdragonAbilityNames,
  mapDdragonChampions,
  mapDdragonItems,
  mapDdragonRunes,
  mapDdragonSpells,
  type AbilityNames,
  type Dataset,
  type IconSource,
} from './mapping';
import {
  championDetailFileSchema,
  championFileSchema,
  clientChampionsSchema,
  clientItemsSchema,
  clientPerksSchema,
  clientPerkStylesSchema,
  clientSpellsSchema,
  clientVersionSchema,
  itemFileSchema,
  runesFileSchema,
  spellsFileSchema,
  versionsSchema,
} from './schemas';

const SCOPE = 'static';
/** The locale everything is available in and the icons are located from (D-032, D-024). */
const DEFAULT_LOCALE = 'en_US';
const LOCALE_PATTERN = /^[a-z]{2}_[A-Z]{2}$/;
/** A patch is looked up again after this long while online, so a new one is seen without a restart. */
const VERSION_TTL_MS = 30 * 60 * 1000;
/** After a failed lookup, do not try again for this long: every call would wait for the timeout. */
const VERSION_RETRY_MS = 60 * 1000;

/** The game client's `/lol-game-data/assets/v1/...` and a few LCU paths, when it is running (D-024). */
export interface ClientGameData {
  getJson(path: string): Promise<unknown>;
  getBytes(path: string): Promise<Uint8Array>;
}

export interface StaticDataOptions {
  /** `%APPDATA%/Pickwise/static`. */
  cacheDir: string;
  appVersion: string;
  logger: Logger;
  /** The client, or null while it is closed. Called on every use, so it may appear later. */
  client?: () => ClientGameData | null;
  /** Injected in tests; the global `fetch` otherwise. */
  fetch?: FetchLike;
  /** Defaults to Data Dragon. */
  baseUrl?: string;
  /** Defaults to CommunityDragon (rank crests only). */
  communityDragonUrl?: string;
  timeoutMs?: number;
  /** Injected in tests. */
  now?: () => number;
}

export interface StaticData extends StaticDataPort {
  /** Names and icon URLs for the renderer (M4, M12). */
  bundle(locale: Locale): Promise<StaticBundle>;
  /** Loads and caches everything a start needs, so the next start works offline. Never throws. */
  warmUp(locale?: Locale): Promise<void>;
  /** The current patch and the ones before it, newest first; only the current one when offline. */
  recentPatches(): Promise<string[]>;
  /** The icons behind `pickwise-asset://`. */
  readonly assets: AssetStore;
}

interface Version {
  /** The Data Dragon version, such as "16.24.1"; null when only the game client told us the patch. */
  ddragon: string | null;
  /** "16.24". */
  patch: string;
  checkedAt: number;
  /** True when it came from Data Dragon just now. */
  online: boolean;
  /** The current patch and the ones before it, newest first. */
  recent: string[];
}

/**
 * Static game data (architecture.md M4, D-024): Data Dragon in English by default, cached on disk per
 * version so a start with no network works, then the game client's own data as a fallback.
 */
export function createStaticData(options: StaticDataOptions): StaticData {
  const { logger } = options;
  const now = options.now ?? Date.now;
  const cache: DiskCache = createDiskCache(options.cacheDir);
  const http: DdragonHttp = createDdragonHttp({
    appVersion: options.appVersion,
    logger,
    ...(options.baseUrl !== undefined && { baseUrl: options.baseUrl }),
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
    ...(options.fetch && { fetch: options.fetch }),
  });
  const communityDragon = createDdragonHttp({
    appVersion: options.appVersion,
    logger,
    baseUrl: options.communityDragonUrl ?? COMMUNITY_DRAGON_URL,
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
    ...(options.fetch && { fetch: options.fetch }),
  });
  const client = (): ClientGameData | null => options.client?.() ?? null;

  // ── Patch detection ──────────────────────────────────────────────────────────────────────────────

  let version: Version | null = null;
  let versionLookup: Promise<Version> | null = null;

  function resolveVersion(): Promise<Version> {
    if (version) {
      const age = now() - version.checkedAt;
      if (age < (version.online ? VERSION_TTL_MS : VERSION_RETRY_MS)) return Promise.resolve(version);
    }
    versionLookup ??= lookupVersion()
      .then((found) => (version = found))
      .finally(() => (versionLookup = null));
    return versionLookup;
  }

  async function lookupVersion(): Promise<Version> {
    try {
      const versions = await http.getJson('api/versions.json', versionsSchema);
      const latest = versions.find((entry) => /^\d+\.\d+\.\d+$/.test(entry));
      if (!latest) throw new StaticDataError('Data Dragon has no versions');
      const patches = versions.filter((entry) => /^\d+\.\d+\.\d+$/.test(entry)).map(patchOf);
      const recent = [...new Set(patches)].slice(0, RECENT_PATCHES);
      return { ddragon: latest, patch: patchOf(latest), checkedAt: now(), online: true, recent };
    } catch (error) {
      logger.warn(SCOPE, 'Data Dragon version not available, using the cache', { error: String(error) });
    }
    const [cached] = await cache.versions();
    if (cached) {
      const patch = patchOf(cached);
      return { ddragon: cached, patch, checkedAt: now(), online: false, recent: [patch] };
    }

    const lcu = client();
    if (lcu) {
      try {
        const raw = clientVersionSchema.parse(await lcu.getJson('/lol-patch/v1/game-version'));
        const patch = patchOf(raw);
        return { ddragon: null, patch, checkedAt: now(), online: false, recent: [patch] };
      } catch (error) {
        logger.warn(SCOPE, 'The game client did not give its patch', { error: String(error) });
      }
    }
    throw new StaticDataError('The patch is unknown: Data Dragon is unreachable and nothing is cached');
  }

  // ── Datasets ─────────────────────────────────────────────────────────────────────────────────────

  interface Spec<File extends z.ZodType, T> {
    /** Cache name and Data Dragon file, without ".json" (it may include a folder). */
    name: string;
    schema: File;
    map(file: z.output<File>): Dataset<T>;
    /** Builds the dataset from the game client; absent for data it does not have. */
    fromClient?(lcu: ClientGameData): Promise<Dataset<T>>;
  }

  const memory = new Map<string, Promise<Dataset<unknown>>>();

  function dataset<File extends z.ZodType, T>(spec: Spec<File, T>, locale: Locale): Promise<Dataset<T>> {
    if (!LOCALE_PATTERN.test(locale)) {
      return Promise.reject(new StaticDataError(`Invalid locale: ${locale}`));
    }
    return resolveVersion().then((current) => {
      const key = `${current.ddragon ?? 'client'}|${locale}|${spec.name}`;
      let pending = memory.get(key);
      if (!pending) {
        pending = loadDataset(spec, locale, current).catch((error: unknown) => {
          memory.delete(key); // a failure is not remembered: the next call tries again
          throw error;
        });
        memory.set(key, pending);
      }
      return pending as Promise<Dataset<T>>;
    });
  }

  async function loadDataset<File extends z.ZodType, T>(
    spec: Spec<File, T>,
    locale: Locale,
    current: Version,
  ): Promise<Dataset<T>> {
    const label = `${spec.name} (${locale})`;
    let failure: unknown;

    if (current.ddragon) {
      const fromCache = await readCached(spec, current.ddragon, locale);
      if (fromCache) return fromCache;
      try {
        const file = await http.getJson(
          `cdn/${current.ddragon}/data/${locale}/${spec.name}.json`,
          spec.schema,
        );
        await cache.writeJson(current.ddragon, locale, spec.name, file).catch((error: unknown) => {
          logger.warn(SCOPE, 'could not write the cache', { name: spec.name, error: String(error) });
        });
        logger.info(SCOPE, 'downloaded', { name: spec.name, locale, version: current.ddragon });
        return spec.map(file);
      } catch (error) {
        failure = error;
        logger.warn(SCOPE, 'download failed', { name: spec.name, locale, error: String(error) });
      }
      // An older cached version beats having nothing: the IDs it knows are still right.
      for (const older of await cache.versions()) {
        if (older === current.ddragon) continue;
        const fromOlder = await readCached(spec, older, locale);
        if (fromOlder) {
          logger.warn(SCOPE, 'using an older cached version', { name: spec.name, version: older });
          return fromOlder;
        }
      }
    }

    const lcu = client();
    if (lcu && spec.fromClient) {
      try {
        const fromClient = await spec.fromClient(lcu);
        logger.warn(SCOPE, 'using the game client data', { name: spec.name });
        return fromClient;
      } catch (error) {
        failure ??= error;
        logger.warn(SCOPE, 'the game client data failed', { name: spec.name, error: String(error) });
      }
    }

    // A locale Data Dragon or the cache lacks falls back to English before giving up.
    if (locale !== DEFAULT_LOCALE) {
      logger.warn(SCOPE, 'falling back to English', { name: spec.name, locale });
      return loadDataset(spec, DEFAULT_LOCALE, current);
    }
    throw new StaticDataError(`No static data for ${label}`, { cause: failure });
  }

  async function readCached<File extends z.ZodType, T>(
    spec: Spec<File, T>,
    ddragonVersion: string,
    locale: Locale,
  ): Promise<Dataset<T> | null> {
    const raw = await cache.readJson(ddragonVersion, locale, spec.name);
    if (raw === undefined) return null;
    try {
      return spec.map(parseStatic(`cached ${spec.name}`, spec.schema, raw));
    } catch (error) {
      logger.warn(SCOPE, 'ignoring an unreadable cache file', { name: spec.name, error: String(error) });
      return null;
    }
  }

  const championsSpec: Spec<typeof championFileSchema, ChampionInfo[]> = {
    name: 'champion',
    schema: championFileSchema,
    map: mapDdragonChampions,
    fromClient: async (lcu) =>
      mapClientChampions(
        parseStatic(
          'champion-summary',
          clientChampionsSchema,
          await lcu.getJson('/lol-game-data/assets/v1/champion-summary.json'),
        ),
      ),
  };
  const itemsSpec: Spec<typeof itemFileSchema, ItemInfo[]> = {
    name: 'item',
    schema: itemFileSchema,
    map: mapDdragonItems,
    fromClient: async (lcu) =>
      mapClientItems(
        parseStatic('items', clientItemsSchema, await lcu.getJson('/lol-game-data/assets/v1/items.json')),
      ),
  };
  const runesSpec: Spec<typeof runesFileSchema, RuneTree[]> = {
    name: 'runesReforged',
    schema: runesFileSchema,
    map: mapDdragonRunes,
    fromClient: async (lcu) =>
      mapClientRunes(
        parseStatic('perks', clientPerksSchema, await lcu.getJson('/lol-game-data/assets/v1/perks.json')),
        parseStatic(
          'perkstyles',
          clientPerkStylesSchema,
          await lcu.getJson('/lol-game-data/assets/v1/perkstyles.json'),
        ),
      ),
  };
  const spellsSpec: Spec<typeof spellsFileSchema, SpellInfo[]> = {
    name: 'summoner',
    schema: spellsFileSchema,
    map: mapDdragonSpells,
    fromClient: async (lcu) =>
      mapClientSpells(
        parseStatic(
          'summoner-spells',
          clientSpellsSchema,
          await lcu.getJson('/lol-game-data/assets/v1/summoner-spells.json'),
        ),
      ),
  };

  const abilitiesSpec: Spec<
    typeof championDetailFileSchema,
    { championId: ChampionId; names: AbilityNames }[]
  > = {
    name: 'championFull',
    schema: championDetailFileSchema,
    map: mapDdragonAbilityNames,
  };

  // ── Icons ────────────────────────────────────────────────────────────────────────────────────────

  async function locate(kind: AssetKind, id: number): Promise<IconSource | undefined> {
    if (kind === 'crest') return crestIcon(id);
    if (kind === 'emblem') return emblemIcon(id);
    if (kind === 'stat') return statIcon(id);
    const loaded =
      kind === 'champion'
        ? await dataset(championsSpec, DEFAULT_LOCALE)
        : kind === 'item'
          ? await dataset(itemsSpec, DEFAULT_LOCALE)
          : kind === 'rune'
            ? await dataset(runesSpec, DEFAULT_LOCALE)
            : kind === 'ability'
              ? await dataset(abilitiesSpec, DEFAULT_LOCALE)
              : await dataset(spellsSpec, DEFAULT_LOCALE);
    return loaded.icons.get(id);
  }

  const assets = createAssetStore({
    cache,
    http,
    communityDragon,
    logger,
    locate,
    version: () => resolveVersion().then((current) => current.ddragon),
    client: () => {
      const lcu = client();
      return lcu ? { getBytes: (path) => lcu.getBytes(path) } : null;
    },
  });

  // ── The port ─────────────────────────────────────────────────────────────────────────────────────

  async function bundle(locale: Locale): Promise<StaticBundle> {
    const [current, champions, items, runes, spells, abilities] = await Promise.all([
      resolveVersion(),
      dataset(championsSpec, locale),
      dataset(itemsSpec, locale),
      dataset(runesSpec, locale),
      dataset(spellsSpec, locale),
      // Only the skill order needs them: without them the bundle is still good.
      dataset(abilitiesSpec, locale).catch(() => null),
    ]);
    const shards = runes.value.find((tree) => tree.isShards)?.slots.map((row) => row.map((rune) => rune.id));
    return {
      patch: current.patch,
      locale,
      champions: champions.value.map((c) => ({
        id: c.id,
        key: c.key,
        name: c.name,
        icon: assetUrl('champion', c.id),
      })),
      items: items.value.map((i) => ({ id: i.id, name: i.name, icon: assetUrl('item', i.id) })),
      // Trees and runes in one list; their IDs never collide, and the editor reads the trees from the port.
      runes: runes.value.flatMap((tree) => [
        { id: tree.id, name: tree.name, icon: assetUrl('rune', tree.id) },
        ...tree.slots.flat().map((r) => ({ id: r.id, name: r.name, icon: assetUrl('rune', r.id) })),
      ]),
      spells: spells.value.map((s) => ({ id: s.id, name: s.name, icon: assetUrl('spell', s.id) })),
      runeTrees: runes.value
        .filter((tree) => !tree.isShards)
        .map((tree) => ({ id: tree.id, slots: tree.slots.map((slot) => slot.map((rune) => rune.id)) })),
      ...(shards && { statShards: [shards[0] ?? [], shards[1] ?? [], shards[2] ?? []] }),
      runeText: Object.fromEntries(
        runes.value.flatMap((tree) => tree.slots.flat().map((rune) => [rune.id, plainText(rune.shortDesc)])),
      ),
      itemCost: Object.fromEntries(items.value.map((item) => [item.id, item.gold.total])),
      ...(abilities && {
        abilities: Object.fromEntries(
          abilities.value.map(({ championId, names }) => [
            championId,
            Object.fromEntries(
              ABILITY_KEYS.flatMap((key, index) => {
                const name = names[key];
                if (name === undefined) return [];
                return [[key, { name, icon: assetUrl('ability', abilityAssetId(championId, index)) }]];
              }),
            ),
          ]),
        ),
      }),
    };
  }

  return {
    assets,
    bundle,
    async currentPatch() {
      return (await resolveVersion()).patch;
    },
    async champions(locale) {
      return structuredClone((await dataset(championsSpec, locale)).value);
    },
    async items(locale) {
      return structuredClone((await dataset(itemsSpec, locale)).value);
    },
    async runes(locale) {
      return structuredClone((await dataset(runesSpec, locale)).value);
    },
    async spells(locale) {
      return structuredClone((await dataset(spellsSpec, locale)).value);
    },
    async abilities(championId: ChampionId, locale: Locale): Promise<ChampionAbilities> {
      const champions = await dataset(championsSpec, locale);
      const champion = champions.value.find((entry) => entry.id === championId);
      if (!champion) throw new StaticDataError(`Unknown champion ${championId}`);
      const detail = await dataset(
        {
          name: `champion/${champion.key}`,
          schema: championDetailFileSchema,
          // The icon map is unused here; abilities are read through the mapper below.
          map: (file) => ({ value: mapDdragonAbilities(championId, file), icons: new Map() }),
        },
        locale,
      );
      return structuredClone(detail.value);
    },
    async recentPatches() {
      return [...(await resolveVersion()).recent];
    },
    async warmUp(locale = DEFAULT_LOCALE) {
      try {
        await bundle(locale);
        logger.info(SCOPE, 'static data ready', { patch: (await resolveVersion()).patch });
      } catch (error) {
        logger.warn(SCOPE, 'static data not ready', { error: String(error) });
      }
    },
  };
}

/** How many patches the filter offers. */
const RECENT_PATCHES = 3;

const ABILITY_KEYS = ['Q', 'W', 'E', 'R'] as const;

/** Data Dragon's rune texts carry tags for the client's tooltips; the renderer shows plain text. */
function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "16.24.1" or "16.24.8469498.1234" to "16.24". */
function patchOf(version: string): string {
  return version.split('.').slice(0, 2).join('.');
}
