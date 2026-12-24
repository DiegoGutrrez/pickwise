import type { Logger } from '../../core/application/ports';
import type { DiskCache } from './disk-cache';
import type { DdragonHttp } from './http';
import { NAMED_ASSETS, type IconSource } from './mapping';

/** The protocol the renderer draws icons from, so it never loads a remote URL (architecture.md M4). */
export const ASSET_SCHEME = 'pickwise-asset';

export const ASSET_KINDS = [
  'champion',
  'item',
  'rune',
  'spell',
  'ability',
  'crest',
  'emblem',
  'stat',
] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** `pickwise-asset://champion/111`. */
export function assetUrl(kind: AssetKind, id: number): string {
  return `${ASSET_SCHEME}://${kind}/${id}`;
}

/**
 * The kind and ID of an asset URL, or null when it is not one (or the ID is not a plain number). Crests,
 * emblems and stat icons go by name (`pickwise-asset://crest/diamond`), from a fixed list each.
 */
export function parseAssetUrl(url: string): { kind: AssetKind; id: number } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${ASSET_SCHEME}:`) return null;
  const kind = ASSET_KINDS.find((candidate) => candidate === parsed.hostname);
  const names: readonly string[] | undefined = kind && NAMED_ASSETS[kind];
  if (kind && names) {
    const id = names.findIndex((name) => `/${name}` === parsed.pathname);
    return id < 0 ? null : { kind, id };
  }
  const match = /^\/(\d{1,9})\/?$/.exec(parsed.pathname);
  if (!kind || !match?.[1]) return null;
  return { kind, id: Number(match[1]) };
}

export interface Asset {
  data: Uint8Array;
  contentType: string;
}

export interface AssetStore {
  /** The icon, from disk, Data Dragon or the game client; null when none has it. */
  get(kind: AssetKind, id: number): Promise<Asset | null>;
}

export interface AssetStoreOptions {
  cache: DiskCache;
  http: DdragonHttp;
  /** CommunityDragon, for the crests Data Dragon lacks (D-083). */
  communityDragon: DdragonHttp;
  logger: Logger;
  /** Where each icon lives (from the English datasets); undefined when the ID is unknown. */
  locate(kind: AssetKind, id: number): Promise<IconSource | undefined>;
  /** The Data Dragon version in use, or null when only the game client is known. */
  version(): Promise<string | null>;
  /** The game client's files, when it is running. */
  client(): { getBytes(path: string): Promise<Uint8Array> } | null;
}

/**
 * Icons on first use: disk first, then Data Dragon (saved to disk), then the icon of an older cached
 * version, then the game client. Concurrent requests for one icon share one download.
 */
export function createAssetStore(options: AssetStoreOptions): AssetStore {
  const { cache, http, communityDragon, logger } = options;
  const inFlight = new Map<string, Promise<Asset | null>>();

  async function fetchIcon(kind: AssetKind, id: number): Promise<Asset | null> {
    const source = await options.locate(kind, id).catch(() => undefined);
    const version = await options.version();
    const folder = version ?? 'client';

    const cached = await cache.readIcon(folder, kind, id);
    if (cached) return asAsset(cached);

    if (source?.communityDragon || (source?.ddragon && version)) {
      try {
        const bytes = source.communityDragon
          ? await communityDragon.getBytes(source.communityDragon)
          : await http.getBytes(`cdn/${(source.ddragon ?? '').replace('{version}', version ?? '')}`);
        await cache.writeIcon(folder, kind, id, bytes).catch(() => undefined);
        return asAsset(bytes);
      } catch {
        logger.debug('static', 'icon not downloaded', { kind, id });
      }
    }

    // An icon cached under an older version is still the right picture.
    for (const older of await cache.versions()) {
      if (older === folder) continue;
      const bytes = await cache.readIcon(older, kind, id);
      if (bytes) return asAsset(bytes);
    }

    const client = options.client();
    if (source?.client && client) {
      try {
        const bytes = await client.getBytes(source.client);
        await cache.writeIcon(folder, kind, id, bytes).catch(() => undefined);
        return asAsset(bytes);
      } catch {
        logger.debug('static', 'icon not read from the client', { kind, id });
      }
    }
    return null;
  }

  return {
    get(kind, id) {
      const key = `${kind}/${id}`;
      let pending = inFlight.get(key);
      if (!pending) {
        pending = fetchIcon(kind, id).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      return pending;
    },
  };
}

function asAsset(data: Uint8Array): Asset {
  return { data, contentType: sniffContentType(data) };
}

/** Data Dragon serves PNGs and the client PNGs or JPEGs; the bytes tell which. */
function sniffContentType(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg';
  if (data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46) return 'image/webp';
  if (data[0] === 0x3c) return 'image/svg+xml'; // "<": the crests
  return 'image/png';
}

/**
 * The handler behind `pickwise-asset://`, in terms of the web `Request` and `Response` so it runs (and is
 * tested) without Electron. Anything but a known kind and a numeric ID is a 404.
 */
export function createAssetRequestHandler(
  store: AssetStore,
  logger: Logger,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const target = parseAssetUrl(request.url);
    if (!target) return new Response('Not found', { status: 404 });
    try {
      const asset = await store.get(target.kind, target.id);
      if (!asset) return new Response('Not found', { status: 404 });
      return new Response(Buffer.from(asset.data), {
        status: 200,
        headers: { 'Content-Type': asset.contentType, 'Cache-Control': 'public, max-age=86400' },
      });
    } catch (error) {
      logger.warn('static', 'asset request failed', {
        kind: target.kind,
        id: target.id,
        error: String(error),
      });
      return new Response('Unavailable', { status: 502 });
    }
  };
}
