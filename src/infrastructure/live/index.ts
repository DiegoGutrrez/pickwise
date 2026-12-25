/*
 * M3 · Live game (architecture.md): polls the Live Client Data API while the game runs. The certificate is
 * self-signed, so verification is off, only ever for 127.0.0.1 (the host is fixed here).
 */
import https from 'node:https';
import type { LiveGamePort, Logger } from '../../core/application/ports';
import { championMemory } from './champions';
import { mapLiveGame } from './mapping';
import { allGameDataSchema } from './schemas';

export const LIVE_POLL_MS = 2_000;
const PORT = 2999;
const TIMEOUT_MS = 1_500;

/** The raw body of one reading; rejects when the game does not answer. */
export type LiveFetch = () => Promise<unknown>;

const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

export const fetchAllGameData: LiveFetch = () =>
  new Promise((resolve, reject) => {
    const request = https.get(
      { host: '127.0.0.1', port: PORT, path: '/liveclientdata/allgamedata', agent, timeout: TIMEOUT_MS },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          // 404 during the loading screen: the game is there but has no data yet.
          if (response.statusCode !== 200) {
            reject(new Error(`Live client answered ${response.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('Live client request timed out')));
    request.on('error', reject);
  });

const hasPlayers = (body: unknown): boolean =>
  Boolean((body as { allPlayers?: unknown[] } | null)?.allPlayers?.length);

export function createLiveGame(options: {
  logger: Logger;
  /** Data Dragon's champions, to tell them from what a disguise shows (D-142). */
  champions: () => Promise<readonly { key: string }[]>;
  fetch?: LiveFetch;
  pollMs?: number;
}): LiveGamePort {
  const { logger, champions, fetch = fetchAllGameData, pollMs = LIVE_POLL_MS } = options;
  return {
    watch(listener) {
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let warned = false;
      const keys = new Set<string>();
      champions().then(
        (list) => list.forEach(({ key }) => keys.add(key.toLowerCase())),
        () => logger.warn('live', 'no champion list: disguises show as they look'),
      );
      const championsOf = championMemory((key) => keys.has(key.toLowerCase()));
      const poll = async () => {
        let body: unknown;
        try {
          body = await fetch();
        } catch {
          body = undefined;
        }
        if (stopped) return;
        const parsed = body === undefined ? null : allGameDataSchema.safeParse(body);
        // The first answers of a game come with no players yet: that is the loading screen.
        if (parsed && !parsed.success && !warned && hasPlayers(body)) {
          warned = true;
          logger.warn('live', 'unexpected live data format', { issues: parsed.error.issues.length });
        }
        listener(parsed?.success ? mapLiveGame(parsed.data, championsOf(parsed.data.allPlayers)) : null);
        if (!stopped) timer = setTimeout(() => void poll(), pollMs);
      };
      void poll();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}
