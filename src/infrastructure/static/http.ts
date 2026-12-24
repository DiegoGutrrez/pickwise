import type { z } from 'zod';
import type { Logger } from '../../core/application/ports';
import { userAgent, type FetchLike } from '../sources/common';
import { StaticDataError } from './errors';

export const DDRAGON_URL = 'https://ddragon.leagueoflegends.com';
/** Only for what Data Dragon lacks (rank crests, D-083). */
export const COMMUNITY_DRAGON_URL = 'https://raw.communitydragon.org/latest';

export interface DdragonHttpOptions {
  appVersion: string;
  logger: Logger;
  /** Defaults to Data Dragon. */
  baseUrl?: string;
  /** Default 8 s, as for the sources (M6). */
  timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  fetch?: FetchLike;
}

export interface DdragonHttp {
  baseUrl: string;
  /** GETs a JSON file under the base URL and validates it. */
  getJson<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>>;
  /** GETs a file under the base URL as bytes (icons). */
  getBytes(path: string): Promise<Uint8Array>;
}

/**
 * Data Dragon over HTTP with the honest User-Agent (D-050). It is a public CDN without keys, so there is
 * no blocking to handle: any failure is a `StaticDataError` and the caller falls back to the cache.
 */
export function createDdragonHttp(options: DdragonHttpOptions): DdragonHttp {
  const baseUrl = (options.baseUrl ?? DDRAGON_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 8000;
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));

  async function get(path: string, accept: string): Promise<Response> {
    const url = `${baseUrl}/${path.replace(/^\/+/, '')}`;
    let response: Response;
    try {
      response = await doFetch(url, {
        method: 'GET',
        headers: { 'User-Agent': userAgent(options.appVersion), Accept: accept },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      options.logger.debug('static', 'request failed', { path });
      throw new StaticDataError(`Could not reach Data Dragon for ${path}`, { cause });
    }
    if (!response.ok) {
      options.logger.debug('static', 'request rejected', { path, status: response.status });
      throw new StaticDataError(`Data Dragon answered ${response.status} for ${path}`);
    }
    return response;
  }

  return {
    baseUrl,
    async getJson(path, schema) {
      const response = await get(path, 'application/json');
      let data: unknown;
      try {
        data = await response.json();
      } catch (cause) {
        throw new StaticDataError(`Data Dragon's ${path} is not JSON`, { cause });
      }
      return parseStatic(path, schema, data);
    },
    async getBytes(path) {
      const response = await get(path, 'image/*');
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** Validates parsed JSON; a mismatch is a `StaticDataError` with the first issues. */
export function parseStatic<S extends z.ZodType>(label: string, schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
  throw new StaticDataError(`${label} does not match the expected format (${issues})`);
}
