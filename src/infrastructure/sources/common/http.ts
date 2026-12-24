import type { z } from 'zod';
import type { Logger } from '../../../core/application/ports';
import type { SourceId } from '../../../core/domain/types';
import { SourceBlockedError, SourceFormatError, SourceUnavailableError } from './errors';
import { structuralFingerprint } from './fingerprint';

/** The public repository, named in the User-Agent so a source can see who is asking (D-050). */
export const PROJECT_URL = 'https://github.com/DiegoGutrrez/pickwise';

/** The honest User-Agent (architecture.md section 1, D-050): never a browser's. */
export function userAgent(appVersion: string): string {
  return `Pickwise/${appVersion} (+${PROJECT_URL})`;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SourceHttpOptions {
  source: SourceId;
  appVersion: string;
  logger: Logger;
  /** Default 8 s (M6). */
  timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  fetch?: FetchLike;
}

export interface SourceHttp {
  /** GETs JSON and validates it; every failure is a typed source error. */
  getJson<S extends z.ZodType>(url: string, schema: S, init?: RequestInit): Promise<z.output<S>>;
  /** POSTs a JSON body and validates the JSON answer (OP.GG's MCP endpoint). */
  postJson<S extends z.ZodType>(
    url: string,
    body: unknown,
    schema: S,
    init?: RequestInit,
  ): Promise<z.output<S>>;
}

const BLOCKED_STATUSES = new Set([401, 403, 429]);

/** Markers of anti-bot challenge pages (Cloudflare and similar). Seeing one means we are blocked. */
const CHALLENGE_MARKERS = [/cf-chl|challenge-platform|cf_chl_opt/i, /captcha/i, /attention required/i];

/**
 * HTTP for the source adapters (M5): honest User-Agent, a timeout, JSON only, and typed errors. Retries,
 * concurrency and caching belong to the data service (M6), not here.
 */
export function createSourceHttp(options: SourceHttpOptions): SourceHttp {
  const { source, logger } = options;
  const timeoutMs = options.timeoutMs ?? 8000;
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const scope = `sources:${source}`;

  async function request<S extends z.ZodType>(
    url: string,
    init: RequestInit,
    schema: S,
  ): Promise<z.output<S>> {
    const headers = new Headers(init.headers);
    headers.set('User-Agent', userAgent(options.appVersion));
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');

    let response: Response;
    try {
      response = await doFetch(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      const timedOut =
        cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
      logger.warn(scope, timedOut ? 'request timed out' : 'request failed', { url: redactUrl(url) });
      throw new SourceUnavailableError(
        source,
        timedOut ? `Timed out after ${timeoutMs} ms` : 'Network error',
        undefined,
        {
          cause,
        },
      );
    }

    const text = await response.text().catch(() => '');
    if (BLOCKED_STATUSES.has(response.status)) {
      logger.warn(scope, 'blocked', { status: response.status });
      throw new SourceBlockedError(source, `HTTP ${response.status}`, response.status);
    }
    if (looksLikeChallenge(response, text)) {
      logger.warn(scope, 'challenge page', { status: response.status });
      throw new SourceBlockedError(source, 'Challenge page', response.status);
    }
    if (!response.ok) {
      throw new SourceUnavailableError(source, `HTTP ${response.status}`, response.status);
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (cause) {
      throw new SourceFormatError(source, 'Response is not JSON', undefined, [], { cause });
    }
    return parseSourceData(source, schema, data);
  }

  return {
    getJson: (url, schema, init = {}) => request(url, { ...init, method: 'GET' }, schema),
    postJson: (url, body, schema, init = {}) => {
      const headers = new Headers(init.headers);
      headers.set('Content-Type', 'application/json');
      return request(url, { ...init, method: 'POST', headers, body: JSON.stringify(body) }, schema);
    },
  };
}

/** Validates already-parsed data; a mismatch is a `SourceFormatError` carrying the fingerprint. */
export function parseSourceData<S extends z.ZodType>(
  source: SourceId,
  schema: S,
  data: unknown,
): z.output<S> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 10)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
  throw new SourceFormatError(
    source,
    'Response does not match the schema',
    structuralFingerprint(data),
    issues,
  );
}

function looksLikeChallenge(response: Response, text: string): boolean {
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('html') && !text.trimStart().startsWith('<')) return false;
  const head = text.slice(0, 20_000);
  return CHALLENGE_MARKERS.some((marker) => marker.test(head));
}

/** Keeps the origin and path only: query strings may carry filters, never anything worth logging. */
function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '(invalid url)';
  }
}
