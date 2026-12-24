import { z } from 'zod';
import type { Clock, LeagueClientPort } from '../../core/application/ports';
import type {
  ChampSelectSnapshot,
  ClientStatus,
  GameId,
  LobbyInfo,
  MatchSearch,
  Phase,
  Unsubscribe,
} from '../../core/domain/types';
import { LcuConnection, type ConnectionDeps } from './connection';
import type { LcuCredentials } from './credentials';
import type { LcuGateway } from './gateway';
import { mapChampSelect, mapLobby, mapMatchSearch, mapPhase, parseLcu } from './mapping';
import { eogStatsBlockSchema, gameflowPhaseSchema } from './schemas';

const SCOPE = 'lcu';

export const GAMEFLOW_URI = '/lol-gameflow/v1/gameflow-phase';
export const CHAMP_SELECT_URI = '/lol-champ-select/v1/session';
export const END_OF_GAME_URI = '/lol-end-of-game/v1/eog-stats-block';
/** Read only: my queue and positions, and the time in queue (the idle view's status line). */
export const LOBBY_URI = '/lol-lobby/v2/lobby';
export const SEARCH_URI = '/lol-matchmaking/v1/search';
/** Answers only once the player is logged in. */
export const ME_URI = '/lol-summoner/v1/current-summoner';

/** The WAMP topics of M1: `OnJsonApiEvent_<uri with / as _>`, minus the leading slash. */
const SUBSCRIPTIONS = [GAMEFLOW_URI, CHAMP_SELECT_URI, END_OF_GAME_URI, LOBBY_URI, SEARCH_URI].map(
  (uri) => `OnJsonApiEvent_${uri.slice(1).replaceAll('/', '_')}`,
);

/** WAMP: `[5, topic]` subscribes; `[8, topic, event]` is an event. */
const WAMP_SUBSCRIBE = 5;
const WAMP_EVENT = 8;

const eventSchema = z.tuple([
  z.literal(WAMP_EVENT),
  z.string(),
  z.object({
    uri: z.string(),
    eventType: z.string(),
    data: z.unknown(),
  }),
]);

/** How many times the initial GETs are retried: the client opens its socket before its APIs are ready. */
const SYNC_ATTEMPTS = 5;
const SYNC_RETRY_MS = 1000;

export interface LeagueClientDeps extends ConnectionDeps {
  gateway: LcuGateway;
  clock: Clock;
}

/**
 * `LeagueClientPort` over the League client's WebSocket (M1). Events only carry changes, so every
 * (re)connection starts with one GET of each subscribed resource. Everything leaves already as domain types.
 */
export class LcuLeagueClient implements LeagueClientPort {
  private readonly connection: LcuConnection;
  private readonly statusListeners = new Set<(status: ClientStatus) => void>();
  private readonly phaseListeners = new Set<(phase: Phase) => void>();
  private readonly champSelectListeners = new Set<(snapshot: ChampSelectSnapshot | null) => void>();
  private readonly gameEndedListeners = new Set<(gameId: GameId) => void>();

  private readonly lobbyListeners = new Set<(lobby: LobbyInfo | null) => void>();
  private readonly searchListeners = new Set<(search: MatchSearch | null) => void>();

  private lastPhase: Phase | null = null;
  private champSelectActive = false;
  private lastEndedGame: GameId | null = null;
  private cancelSync: (() => void) | null = null;

  constructor(private readonly deps: LeagueClientDeps) {
    this.connection = new LcuConnection(deps, {
      isReady: (credentials) => deps.gateway.answers(credentials, ME_URI),
      onConnected: (credentials) => {
        this.handleConnected(credentials);
      },
      onMessage: (text) => {
        this.handleMessage(text);
      },
      onDisconnected: () => {
        this.handleDisconnected();
      },
    });
    this.connection.onStatus((status) => {
      for (const listener of [...this.statusListeners]) listener(status);
    });
  }

  /** Starts looking for the client and keeps connecting for as long as the app runs. */
  start(): void {
    this.connection.start();
  }

  stop(): void {
    this.connection.stop();
  }

  status(): ClientStatus {
    return this.connection.status();
  }
  onStatus(listener: (status: ClientStatus) => void): Unsubscribe {
    return subscribe(this.statusListeners, listener);
  }
  onPhase(listener: (phase: Phase) => void): Unsubscribe {
    return subscribe(this.phaseListeners, listener);
  }
  onChampSelect(listener: (snapshot: ChampSelectSnapshot | null) => void): Unsubscribe {
    return subscribe(this.champSelectListeners, listener);
  }
  onGameEnded(listener: (gameId: GameId) => void): Unsubscribe {
    return subscribe(this.gameEndedListeners, listener);
  }

  onLobby(listener: (lobby: LobbyInfo | null) => void): Unsubscribe {
    return subscribe(this.lobbyListeners, listener);
  }
  onMatchSearch(listener: (search: MatchSearch | null) => void): Unsubscribe {
    return subscribe(this.searchListeners, listener);
  }

  // ─── Connection events ─────────────────────────────────────────────────────────────────────────────

  private handleConnected(credentials: LcuCredentials): void {
    this.deps.gateway.setCredentials(credentials);
    for (const topic of SUBSCRIPTIONS) this.connection.send(JSON.stringify([WAMP_SUBSCRIBE, topic]));
    void this.sync(1);
  }

  private handleDisconnected(): void {
    this.cancelSync?.();
    this.cancelSync = null;
    this.deps.gateway.setCredentials(null);
    // The client went away: whatever was happening is over for us, and the next connection starts fresh.
    this.setChampSelect(null);
    this.setLobby(null);
    this.setSearch(null);
    this.setPhase('idle');
    this.lastPhase = null;
  }

  /** The initial GETs. A failure is retried a few times, then left to the events. */
  private async sync(attempt: number): Promise<void> {
    try {
      this.handlePhase(await this.deps.gateway.get(GAMEFLOW_URI));
      this.handleChampSelect('Update', await this.deps.gateway.getOrNull(CHAMP_SELECT_URI));
      await this.syncIdle();
    } catch (error) {
      if (!this.deps.gateway.connected) return;
      this.deps.logger.warn(SCOPE, 'initial sync failed', { attempt, error: String(error) });
      if (attempt >= SYNC_ATTEMPTS) return;
      this.cancelSync = this.deps.setTimer(() => {
        this.cancelSync = null;
        void this.sync(attempt + 1);
      }, SYNC_RETRY_MS);
    }
  }

  /** The lobby and the search only feed the status line: a failure means unknown, and is not retried. */
  private async syncIdle(): Promise<void> {
    const read = (uri: string): Promise<unknown> => this.deps.gateway.getOrNull(uri).catch(() => null);
    this.setLobby(mapLobby(await read(LOBBY_URI)));
    this.setSearch(mapMatchSearch(await read(SEARCH_URI)));
  }

  private handleMessage(text: string): void {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return; // the client also sends empty keep-alive frames
    }
    const parsed = eventSchema.safeParse(message);
    if (!parsed.success) return;
    const { uri, eventType, data } = parsed.data[2];
    try {
      if (uri === GAMEFLOW_URI) this.handlePhase(data);
      else if (uri === CHAMP_SELECT_URI) this.handleChampSelect(eventType, data);
      else if (uri === END_OF_GAME_URI) this.handleEndOfGame(eventType, data);
      else if (uri === LOBBY_URI) this.setLobby(eventType === 'Delete' ? null : mapLobby(data));
      else if (uri === SEARCH_URI) this.setSearch(eventType === 'Delete' ? null : mapMatchSearch(data));
    } catch (error) {
      // A response we cannot read must never take the app down (D-022); the next event may be fine.
      this.deps.logger.warn(SCOPE, 'event ignored', { uri, error: String(error) });
    }
  }

  // ─── Resources ─────────────────────────────────────────────────────────────────────────────────────

  private handlePhase(raw: unknown): void {
    const phase = mapPhase(parseLcu('gameflow phase', gameflowPhaseSchema, raw));
    this.setPhase(phase);
    // Champ select cannot outlive its phase, even if the Delete event is late or lost.
    if (phase !== 'champSelect') this.setChampSelect(null);
  }

  private handleChampSelect(eventType: string, raw: unknown): void {
    if (eventType === 'Delete' || raw === null || raw === undefined) {
      this.setChampSelect(null);
      return;
    }
    this.setChampSelect(mapChampSelect(raw, this.deps.clock.now().toISOString()));
  }

  private handleEndOfGame(eventType: string, raw: unknown): void {
    if (eventType === 'Delete' || raw === null || raw === undefined) return;
    const { gameId } = parseLcu('end of game stats', eogStatsBlockSchema, raw);
    // The block is updated a few times while the end screen loads: report each game once.
    if (gameId === this.lastEndedGame) return;
    this.lastEndedGame = gameId;
    this.deps.logger.debug(SCOPE, 'game ended');
    for (const listener of [...this.gameEndedListeners]) listener(gameId);
  }

  private setLobby(lobby: LobbyInfo | null): void {
    for (const listener of [...this.lobbyListeners]) listener(lobby);
  }

  private setSearch(search: MatchSearch | null): void {
    for (const listener of [...this.searchListeners]) listener(search);
  }

  private setPhase(phase: Phase): void {
    if (phase === this.lastPhase) return;
    this.lastPhase = phase;
    this.deps.logger.debug(SCOPE, 'phase', { phase });
    for (const listener of [...this.phaseListeners]) listener(phase);
  }

  /** Every update is passed on; the end is reported once (null), not once per source of the news. */
  private setChampSelect(snapshot: ChampSelectSnapshot | null): void {
    if (snapshot === null && !this.champSelectActive) return;
    this.champSelectActive = snapshot !== null;
    for (const listener of [...this.champSelectListeners]) listener(snapshot);
  }
}

function subscribe<T>(listeners: Set<T>, listener: T): Unsubscribe {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
