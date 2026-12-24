import https from 'node:https';
import WebSocket from 'ws';
import type { LcuSocket, SocketHandlers } from './connection';
import type { LcuCredentials } from './credentials';
import type { LcuRequester, LcuResponse } from './gateway';

/**
 * The Node side of the adapter: HTTPS and WebSocket to the League client. The client's certificate is
 * self-signed, so verification is off, and that is only ever done for `127.0.0.1` (the host is fixed
 * here, never taken from input).
 */
const HOST = '127.0.0.1';
const REQUEST_TIMEOUT_MS = 15_000; // the match history list takes about 3 s the first time

const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });

function authorization(credentials: LcuCredentials): string {
  return 'Basic ' + Buffer.from(`riot:${credentials.password}`).toString('base64');
}

export const nodeRequester: LcuRequester = {
  request(credentials, method, path, body) {
    return new Promise<LcuResponse>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const request = https.request(
        {
          host: HOST,
          port: credentials.port,
          path,
          method,
          agent,
          timeout: REQUEST_TIMEOUT_MS,
          headers: {
            Authorization: authorization(credentials),
            Accept: 'application/json',
            ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let parsed: unknown;
            try {
              parsed = text ? (JSON.parse(text) as unknown) : undefined;
            } catch {
              parsed = undefined;
            }
            resolve({ status: response.statusCode ?? 0, body: parsed });
          });
          response.on('error', reject);
        },
      );
      request.on('timeout', () => request.destroy(new Error('League client request timed out')));
      request.on('error', reject);
      request.end(payload);
    });
  },
};

export function openNodeSocket(credentials: LcuCredentials, handlers: SocketHandlers): LcuSocket {
  const socket = new WebSocket(`wss://${HOST}:${credentials.port}`, {
    headers: { Authorization: authorization(credentials) },
    rejectUnauthorized: false,
  });
  let closed = false;
  socket.on('open', () => {
    handlers.onOpen();
  });
  socket.on('message', (data: WebSocket.RawData) => {
    const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
    handlers.onMessage(buffer.toString('utf8'));
  });
  // 'error' is always followed by 'close', which is where the connection loop reacts.
  socket.on('error', () => undefined);
  socket.on('close', () => {
    if (closed) return;
    closed = true;
    handlers.onClose();
  });
  return {
    send: (text) => {
      socket.send(text);
    },
    close: () => {
      socket.close();
    },
  };
}

/** A plain timer, as the connection loop's `setTimer`. */
export function nodeSetTimer(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  return () => {
    clearTimeout(timer);
  };
}
