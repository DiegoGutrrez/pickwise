import { z } from 'zod';
import type { Logger } from '../../../core/application/ports';
import { SourceFormatError, SourceUnavailableError } from '../common/errors';
import { createSourceHttp, parseSourceData, type FetchLike } from '../common/http';
import { createLimiter, limiterForOneQuery, type Limiter } from '../common/limit';

const SOURCE = 'opgg' as const;

export const OPGG_MCP_ENDPOINT = 'https://mcp-api.op.gg/mcp';
const PROTOCOL_VERSION = '2025-03-26';

const SESSION_HEADER = 'Mcp-Session-Id';

/** The limit per source of M6 (architecture.md), here for the HTTP requests themselves. */
const MAX_REQUESTS_IN_FLIGHT = 4;

/** The text blocks of a tool answer, in order. The first one holds the data; later ones are page links. */
export interface McpToolResult {
  texts: string[];
}

export interface McpClient {
  /** Calls a tool, starting the session first when there is none. */
  callTool: (name: string, args: Record<string, unknown>) => Promise<McpToolResult>;
  /** The `callTool` of one query: after one of its calls fails, those still waiting are not sent. */
  callsOfOneQuery(): McpClient['callTool'];
}

export interface McpClientOptions {
  appVersion: string;
  logger: Logger;
  endpoint?: string;
  timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  fetch?: FetchLike;
}

const envelopeSchema = z.object({
  id: z.union([z.number(), z.string(), z.null()]).optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

const toolResultSchema = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  isError: z.boolean().optional(),
});

const initializeResultSchema = z.object({
  protocolVersion: z.string(),
  serverInfo: z.object({ name: z.string() }).optional(),
});

/**
 * A minimal MCP client over Streamable HTTP (JSON-RPC 2.0), enough to call tools: `initialize`, the
 * `initialized` notification, then `tools/call`. No AI is involved (D-050: OP.GG only through its MCP).
 *
 * It reuses the shared source HTTP helper (honest User-Agent, timeout, typed errors, challenge detection)
 * by wrapping `fetch`: the wrapper keeps the session ID, and turns a Server-Sent Events answer or an empty
 * 202 into the plain JSON the helper expects. A session the server forgot (HTTP 404) is started again once.
 *
 * The client has at most 4 HTTP requests in flight, the handshake ones included (M6). A slot is taken for one
 * request only, never while waiting for the session, and the HTTP timeout starts when the request is sent.
 */
export function createMcpClient(options: McpClientOptions): McpClient {
  const endpoint = options.endpoint ?? OPGG_MCP_ENDPOINT;
  const rawFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  let sessionId: string | null = null;
  let session: Promise<void> | null = null;
  let nextId = 1;
  const slots = createLimiter(MAX_REQUESTS_IN_FLIGHT);

  const http = createSourceHttp({
    source: SOURCE,
    appVersion: options.appVersion,
    logger: options.logger,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    fetch: async (url, init) => {
      const response = await rawFetch(url, init);
      const id = response.headers.get(SESSION_HEADER);
      if (id) sessionId = id;
      return normalizeResponse(response, requestId(init));
    },
  });

  async function rpc(method: string, params: unknown, id = sessionId): Promise<unknown> {
    const body = { jsonrpc: '2.0', id: nextId++, method, params };
    const envelope = await http.postJson(endpoint, body, envelopeSchema, { headers: headers(id) });
    if (envelope.error) {
      // The server understood the request and said no (an unknown champion, a position without data):
      // that is no data for this query, not a change of format.
      throw new SourceUnavailableError(
        SOURCE,
        `OP.GG MCP error ${envelope.error.code}: ${envelope.error.message}`,
      );
    }
    return envelope.result;
  }

  async function notify(method: string): Promise<void> {
    await slots(() =>
      http.postJson(endpoint, { jsonrpc: '2.0', method }, z.unknown(), { headers: headers() }),
    );
  }

  function headers(id = sessionId): Headers {
    const result = new Headers({ Accept: 'application/json, text/event-stream' });
    if (id) result.set(SESSION_HEADER, id);
    return result;
  }

  async function startSession(): Promise<void> {
    sessionId = null;
    const result = await slots(() =>
      rpc('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'Pickwise', version: options.appVersion },
      }),
    );
    const init = parseSourceData(SOURCE, initializeResultSchema, result);
    options.logger.debug('sources:opgg', 'mcp session started', {
      server: init.serverInfo?.name ?? null,
      protocol: init.protocolVersion,
    });
    await notify('notifications/initialized');
  }

  function ensureSession(): Promise<void> {
    session ??= startSession().catch((error: unknown) => {
      session = null;
      throw error;
    });
    return session;
  }

  /** One `tools/call` request. It may wait for a slot, so the session it was built for is passed along. */
  async function callOnce(
    name: string,
    args: Record<string, unknown>,
    id: string | null,
  ): Promise<McpToolResult> {
    const raw = await rpc('tools/call', { name, arguments: args }, id);
    const result = parseSourceData(SOURCE, toolResultSchema, raw);
    const texts = result.content.flatMap((block) =>
      block.type === 'text' && block.text !== undefined ? [block.text] : [],
    );
    if (result.isError) {
      throw new SourceUnavailableError(
        SOURCE,
        `OP.GG tool ${name} failed: ${(texts[0] ?? '').slice(0, 200)}`,
      );
    }
    if (texts.length === 0) {
      throw new SourceFormatError(SOURCE, `OP.GG tool ${name} answered without text`, undefined, [
        'content: no text block',
      ]);
    }
    return { texts };
  }

  async function callTool(name: string, args: Record<string, unknown>, run: Limiter): Promise<McpToolResult> {
    await ensureSession();
    const used = sessionId;
    try {
      return await run(() => callOnce(name, args, used));
    } catch (error) {
      if (!isHttp404(error) || used === null) throw error;
      // The server dropped our session: start another one, once, unless another call already has.
      if (sessionId === used) {
        options.logger.info('sources:opgg', 'mcp session expired, starting a new one');
        session = null;
      }
      await ensureSession();
      const renewed = sessionId;
      return run(() => callOnce(name, args, renewed));
    }
  }

  return {
    callTool: (name, args) => callTool(name, args, slots),
    callsOfOneQuery() {
      // A 404 is an expired session: the call is sent again, so its siblings are too.
      const run = limiterForOneQuery(slots, (error) => !isHttp404(error));
      return (name, args) => callTool(name, args, run);
    },
  };
}

function isHttp404(error: unknown): boolean {
  return error instanceof SourceUnavailableError && error.status === 404;
}

/** The JSON-RPC `id` of a request body, so the right message can be picked out of an event stream. */
function requestId(init: RequestInit | undefined): number | string | null {
  if (typeof init?.body !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(init.body);
    if (typeof parsed === 'object' && parsed !== null && 'id' in parsed) {
      const id = parsed.id;
      if (typeof id === 'number' || typeof id === 'string') return id;
    }
  } catch {
    /* not JSON: nothing to match */
  }
  return null;
}

/**
 * Gives the HTTP helper plain JSON: the matching message of a Server-Sent Events stream, `null` for the
 * empty answer to a notification, and anything else untouched (including errors and challenge pages).
 */
async function normalizeResponse(response: Response, id: number | string | null): Promise<Response> {
  // A failure while reading the body (a timeout, a dropped connection) is the helper's to classify.
  const text = await response.text();
  const type = response.headers.get('content-type') ?? '';
  let body = text;
  if (type.includes('text/event-stream')) {
    body = pickEventMessage(text, id) ?? text;
  } else if (response.ok && text.trim() === '') {
    body = 'null';
  }
  const headers = new Headers(response.headers);
  if (response.ok && body !== text) headers.set('content-type', 'application/json');
  headers.delete('content-length');
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

/** The `data` of the last event whose JSON-RPC `id` matches, or null when none does. */
export function pickEventMessage(stream: string, id: number | string | null): string | null {
  const events = stream.replace(/\r\n?/g, '\n').split('\n\n');
  for (const event of events.reverse()) {
    const data = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data.trim() === '') continue;
    try {
      const message: unknown = JSON.parse(data);
      if (typeof message === 'object' && message !== null && 'id' in message && message.id === id) {
        return data;
      }
    } catch {
      /* not a JSON-RPC message: keep looking */
    }
  }
  return null;
}
