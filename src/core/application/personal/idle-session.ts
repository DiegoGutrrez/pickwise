/**
 * What the idle view needs and nobody else keeps: my stored games (read again only when they change), the
 * lobby and the queue of the client, and the patch trends (asked only while idle, through the data cache).
 */
import {
  DEFAULT_ROLE,
  detailsNeeded,
  type GameMode,
  mainRole,
  patchTrends,
  type RoleChoice,
} from '../../domain/idle';
import type {
  ChampionListEntry,
  ClientStatus,
  Filters,
  LobbyInfo,
  MatchSearch,
  Phase,
  RankedQueue,
  RankSnapshot,
  Role,
  SourceId,
  StoredGame,
  StoredGameSummary,
} from '../../domain/types';
import type { IdleTrends, IdleView } from '../../../shared/contract';
import type { DataService } from '../data/data-service';
import type { Clock, Logger } from '../ports';
import { presentIdle, RECENT_ROWS } from '../presenter/idle-view';
import type { PersonalService } from './personal-service';

/** The one source that answers for an old patch (D-088). */
const TREND_SOURCE: SourceId = 'lolalytics';
/** Lists only the trends use: asked to one source, without telling the rest of the app. */
const TREND_ONLY = { quiet: true, only: TREND_SOURCE };
/** The client counts whole seconds: a start time this close to the known one is the same search. */
const SEARCH_JITTER_MS = 2500;

export interface IdleDeps {
  personal: PersonalService;
  data: Pick<DataService, 'getTierList'>;
  clock: Clock;
  logger: Logger;
  /** Something the view draws changed. */
  onChange(): void;
  /** The sources were asked for the trends: there may be new health records. */
  onSourcesAsked(): void;
}

export interface TrendRequest {
  /** The filters in use. The comparison is always with the current patch, whatever theirs is. */
  filters: Filters;
  patch: string;
  previousPatch: string;
  /** Whether the trend source is enabled. */
  enabled: boolean;
  minSharePct: number;
}

export class IdleSession {
  private summaries: StoredGameSummary[] = [];
  private games: StoredGame[] = [];
  private ranks: Record<RankedQueue, RankSnapshot[]> = { solo: [], flex: [] };
  private lobby: LobbyInfo | null = null;
  private search: { since: string | null; estimatedS: number | null } | null = null;
  private endedGameId: number | null = null;
  /** The position picked by hand, until the app closes; null follows the one I play most. */
  private selected: RoleChoice | null = null;
  /** The game mode picked, until the app closes (D-137). */
  private mode: GameMode = 'all';
  private trends: IdleTrends | null = null;
  private trendsLoading = false;
  private trendRequest: TrendRequest | null = null;
  private trendRun: Promise<void> | null = null;
  private gamesRun: Promise<void> | null = null;
  private gamesDirty = false;

  constructor(private readonly deps: IdleDeps) {}

  /** Reads the stored games again. Calls made while reading ask for one more pass. */
  loadGames(): Promise<void> {
    this.gamesDirty = true;
    this.gamesRun ??= this.readGames()
      .catch((error: unknown) => this.logError('Could not read my stored games', error))
      .finally(() => {
        this.gamesRun = null;
      });
    return this.gamesRun;
  }

  /** The client repeats itself: nothing is told when the view would not change. */
  setLobby(lobby: LobbyInfo | null): void {
    if (JSON.stringify(lobby) === JSON.stringify(this.lobby)) return;
    this.lobby = lobby;
    this.deps.onChange();
  }

  setSearch(search: MatchSearch | null): void {
    let next: typeof this.search = null;
    if (search) {
      const since = this.deps.clock.now().getTime() - search.timeInQueueS * 1000;
      const known = this.search?.since ?? null;
      next = {
        since:
          known !== null && Math.abs(Date.parse(known) - since) < SEARCH_JITTER_MS
            ? known
            : new Date(since).toISOString(),
        estimatedS: search.estimatedS,
      };
    }
    if (next?.since === this.search?.since && next?.estimatedS === this.search?.estimatedS) return;
    this.search = next;
    this.deps.onChange();
  }

  gameEnded(gameId: number): void {
    if (gameId === this.endedGameId) return;
    this.endedGameId = gameId;
    this.deps.onChange();
  }

  /** A new game starts: the one that ended before is no longer news. */
  phaseChanged(phase: Phase): void {
    if (phase === 'champSelect' || phase === 'inGame') this.endedGameId = null;
  }

  /**
   * Compares the current patch with the previous one. Cheap to call often: the data service answers from its
   * cache. Calls made while one is running are answered by one more run with the latest request.
   */
  loadTrends(request: TrendRequest): Promise<void> {
    this.trendRequest = request;
    this.trendRun ??= this.runTrends().finally(() => {
      this.trendRun = null;
    });
    return this.trendRun;
  }

  /** Shows another position; picking the one I play most goes back to following it (D-114). */
  selectRole(role: RoleChoice): Promise<void> {
    const next = role === (mainRole(this.summaries) ?? DEFAULT_ROLE) ? null : role;
    if (next === this.selected) return Promise.resolve();
    this.selected = next;
    // Another position needs other games read whole.
    return this.loadGames();
  }

  /** Shows the games of another mode (D-137). */
  selectMode(mode: GameMode): Promise<void> {
    if (mode === this.mode) return Promise.resolve();
    this.mode = mode;
    return this.loadGames();
  }

  /** The position the trends are about: the one the view shows, else the one I play most (D-102, D-114). */
  get trendRole(): Role {
    return (this.selected === 'ALL' ? null : this.selected) ?? mainRole(this.summaries) ?? DEFAULT_ROLE;
  }

  /** Asks again for the current list of my position. The support one is refreshed with the app's own lists. */
  async refreshTrendList(filters: Filters): Promise<void> {
    const role = this.trendRole;
    if (role === 'UTILITY') return;
    await this.deps.data.getTierList(
      { role, filters: { ...filters, patch: null } },
      { ...TREND_ONLY, refresh: true },
    );
  }

  view(input: { clientStatus: ClientStatus; phase: Phase; lists: readonly ChampionListEntry[] }): IdleView {
    return presentIdle({
      ...input,
      lobby: this.lobby,
      search: this.search,
      endedGameId: this.endedGameId,
      selectedRole: this.selected,
      mode: this.mode,
      summaries: this.summaries,
      games: this.games,
      rankHistory: this.ranks,
      profile: this.deps.personal.getProfile(),
      lastRanks: this.deps.personal.lastRanks(),
      // Those of the position left behind are not shown while the new ones are asked for.
      trends: this.trends?.role === this.trendRole ? this.trends : null,
      trendsLoading: this.trendsLoading,
      gamesSync: this.deps.personal.gamesSync(),
    });
  }

  private async readGames(): Promise<void> {
    while (this.gamesDirty) {
      this.gamesDirty = false;
      const summaries = await this.deps.personal.gameSummaries();
      const limit = detailsNeeded(
        summaries,
        { mode: this.mode, role: this.selected ?? mainRole(summaries) ?? DEFAULT_ROLE },
        RECENT_ROWS,
      );
      this.games = await this.deps.personal.recentGames(limit);
      this.summaries = summaries;
      this.ranks = {
        solo: await this.deps.personal.rankHistory('solo'),
        flex: await this.deps.personal.rankHistory('flex'),
      };
      this.deps.onChange();
    }
  }

  private async runTrends(): Promise<void> {
    // One turn later, so that calls made together become one run.
    await Promise.resolve();
    while (this.trendRequest) {
      const request = this.trendRequest;
      this.trendRequest = null;
      try {
        await this.gamesRun; // they say which position is mine
        await this.readTrends(request);
      } catch (error) {
        this.logError('Could not work out the patch trends', error);
      }
    }
    this.trendsLoading = false;
    this.deps.onSourcesAsked();
    this.deps.onChange();
  }

  private async readTrends({
    filters,
    patch,
    previousPatch,
    enabled,
    minSharePct,
  }: TrendRequest): Promise<void> {
    if (!enabled) {
      this.trends = null;
      return;
    }
    const role = this.trendRole;
    if (this.trends?.role !== role) this.trends = null;
    if (!this.trends) {
      this.trendsLoading = true;
      this.deps.onChange();
    }
    // For support with the current patch this is the list the app uses anyway; otherwise it is extra too.
    const current = await this.deps.data.getTierList(
      { role, filters: { ...filters, patch: null } },
      role === 'UTILITY' && filters.patch === null ? {} : TREND_ONLY,
    );
    const previous = await this.deps.data.getTierList(
      { role, filters: { ...filters, patch: previousPatch } },
      TREND_ONLY,
    );
    // Lists with another rank or region are fallbacks: comparing them would not be like with like.
    const answered = (result: typeof current) =>
      result.status === 'ok' && result.sources.some((s) => s.source === TREND_SOURCE) ? result : null;
    const [now, before] = [answered(current), answered(previous)];
    if (!now || !before) {
      this.trends = null;
      return;
    }
    const found = patchTrends(now.data, before.data, TREND_SOURCE, minSharePct);
    this.trends =
      found.rising.length + found.falling.length > 0 ? { role, patch, previousPatch, ...found } : null;
  }

  private logError(message: string, error: unknown): void {
    this.deps.logger.warn('idle', message, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
