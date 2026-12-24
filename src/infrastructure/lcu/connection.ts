import type { Logger } from '../../core/application/ports';
import type { ClientStatus, Unsubscribe } from '../../core/domain/types';
import type { LcuCredentials } from './credentials';

/** What the connection needs from a WebSocket; `ws` in production, a fake in tests. */
export interface LcuSocket {
  send(data: string): void;
  close(): void;
}

export interface SocketHandlers {
  onOpen(): void;
  onMessage(text: string): void;
  /** Called once, for a failed attempt and for a normal close alike. */
  onClose(): void;
}

export interface ConnectionDeps {
  /** Lockfile, then process command line; null while the client is not running. */
  findCredentials(): Promise<LcuCredentials | null>;
  openSocket(credentials: LcuCredentials, handlers: SocketHandlers): LcuSocket;
  /** Runs `fn` after `ms`; the returned function cancels it. */
  setTimer(fn: () => void, ms: number): () => void;
  logger: Logger;
}

export interface ConnectionEvents {
  /** Whether the client can answer yet: its socket opens before the player is logged in. */
  isReady(credentials: LcuCredentials): Promise<boolean>;
  /** The client is ready: subscribe and do the initial GETs. */
  onConnected(credentials: LcuCredentials): void;
  onMessage(text: string): void;
  /** The connection was lost after `onConnected`. */
  onDisconnected(): void;
}

/** While disconnected, look for the client this often (M1: every 2 s). */
export const SEARCH_INTERVAL_MS = 2000;
/** Failed connection attempts back off from the search interval up to this. */
export const MAX_BACKOFF_MS = 30_000;
/** A socket that has not opened by then counts as a failed attempt. */
export const CONNECT_TIMEOUT_MS = 10_000;
/** With the socket open, ask this often whether the client is ready. */
export const READY_INTERVAL_MS = 1000;
/**
 * A starting client refuses a few attempts: until this many in a row (about a minute) it still shows as
 * connecting. More than that is probably a lockfile left behind.
 */
export const STARTING_ATTEMPTS = 6;

/** Delay before the next try after `failures` failed attempts in a row (2 s, 4 s, 8 s… up to 30 s). */
export function backoffMs(failures: number): number {
  if (failures <= 0) return SEARCH_INTERVAL_MS;
  return Math.min(SEARCH_INTERVAL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS);
}

const SCOPE = 'lcu';

/**
 * The connection loop (M1): `disconnected` → look for credentials every 2 s → `connecting` → `connected`
 * once the client is ready; when the socket closes, it starts again; failed attempts back off. It knows nothing about what travels
 * over the socket, so it is tested with a fake socket and fake timers.
 */
export class LcuConnection {
  private current: ClientStatus = 'disconnected';
  private readonly listeners = new Set<(status: ClientStatus) => void>();
  private running = false;
  /** Bumped on every attempt and on `stop`, so callbacks of an old attempt are ignored. */
  private generation = 0;
  private socket: LcuSocket | null = null;
  private cancelTimer: (() => void) | null = null;
  private failures = 0;

  constructor(
    private readonly deps: ConnectionDeps,
    private readonly events: ConnectionEvents,
  ) {}

  status(): ClientStatus {
    return this.current;
  }

  onStatus(listener: (status: ClientStatus) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Sends text over the open socket; false when there is none. */
  send(text: string): boolean {
    if (this.current !== 'connected' || !this.socket) return false;
    this.socket.send(text);
    return true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.failures = 0;
    void this.search(++this.generation);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.generation++;
    this.cancelTimer?.();
    this.cancelTimer = null;
    const wasConnected = this.current === 'connected';
    this.socket?.close();
    this.socket = null;
    this.setStatus('disconnected');
    if (wasConnected) this.events.onDisconnected();
  }

  private async search(generation: number): Promise<void> {
    let credentials: LcuCredentials | null = null;
    try {
      credentials = await this.deps.findCredentials();
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'looking for the client failed', { error: String(error) });
    }
    if (generation !== this.generation) return;
    if (!credentials) {
      this.failures = 0;
      this.setStatus('disconnected');
      this.retryIn(SEARCH_INTERVAL_MS, generation);
      return;
    }
    this.deps.logger.debug(SCOPE, 'client found', { source: credentials.source, port: credentials.port });
    this.connect(credentials, generation);
  }

  private connect(credentials: LcuCredentials, generation: number): void {
    if (this.failures < STARTING_ATTEMPTS) this.setStatus('connecting');
    let opened = false;
    const cancelTimeout = this.deps.setTimer(() => {
      if (generation !== this.generation || opened) return;
      this.deps.logger.warn(SCOPE, 'connection timed out');
      this.socket?.close();
      this.afterClose(generation);
    }, CONNECT_TIMEOUT_MS);

    this.socket = this.deps.openSocket(credentials, {
      onOpen: () => {
        if (generation !== this.generation) return;
        opened = true;
        cancelTimeout();
        void this.awaitReady(credentials, generation);
      },
      onMessage: (text) => {
        if (generation === this.generation && this.current === 'connected') this.events.onMessage(text);
      },
      onClose: () => {
        cancelTimeout();
        this.afterClose(generation);
      },
    });
  }

  private async awaitReady(credentials: LcuCredentials, generation: number): Promise<void> {
    const ready = await this.events.isReady(credentials).catch(() => false);
    if (generation !== this.generation) return;
    if (!ready) {
      this.cancelTimer = this.deps.setTimer(() => {
        this.cancelTimer = null;
        if (generation === this.generation) void this.awaitReady(credentials, generation);
      }, READY_INTERVAL_MS);
      return;
    }
    this.failures = 0;
    // The owner sets itself up first: whoever hears 'connected' asks the client right away.
    this.current = 'connected';
    this.events.onConnected(credentials);
    this.notifyStatus();
  }

  private afterClose(generation: number): void {
    if (generation !== this.generation) return;
    this.generation++;
    this.socket = null;
    this.cancelTimer?.();
    this.cancelTimer = null;
    if (this.current === 'connected') {
      this.setStatus('disconnected');
      this.deps.logger.info(SCOPE, 'connection closed');
      this.events.onDisconnected();
      this.retryIn(SEARCH_INTERVAL_MS, this.generation);
    } else {
      this.failures++;
      if (this.failures >= STARTING_ATTEMPTS) this.setStatus('disconnected');
      const delay = backoffMs(this.failures);
      this.deps.logger.warn(SCOPE, 'connection failed', { failures: this.failures, retryInMs: delay });
      this.retryIn(delay, this.generation);
    }
  }

  private retryIn(ms: number, generation: number): void {
    this.cancelTimer = this.deps.setTimer(() => {
      this.cancelTimer = null;
      if (generation === this.generation && this.running) void this.search(++this.generation);
    }, ms);
  }

  private setStatus(status: ClientStatus): void {
    if (this.current === status) return;
    this.current = status;
    this.notifyStatus();
  }

  private notifyStatus(): void {
    for (const listener of [...this.listeners]) listener(this.current);
  }
}
