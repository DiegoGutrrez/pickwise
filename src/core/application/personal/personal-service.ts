/**
 * M8 · Personal service (architecture.md). Reads my account from the League client (D-005), keeps a local
 * store of my finished games (D-024) and answers "how have I done against X". No personal data in logs.
 */
import { rankedQueue, tierForFilters, toStoredGame } from '../../domain/personal';
import type {
  ChampionId,
  GameId,
  Mastery,
  Me,
  RankedQueue,
  Ranks,
  RankSnapshot,
  Role,
  Settings,
  StoredGame,
  StoredGameSummary,
  Tier,
  Unsubscribe,
} from '../../domain/types';
import type {
  Clock,
  GamesRepo,
  LeagueClientPort,
  Logger,
  MatchHistoryPort,
  PlayerProfilePort,
  RankRepo,
  SeenRank,
} from '../ports';

const SCOPE = 'personal';
/** While the client is logging in it cannot answer yet: tried again, waiting longer up to the maximum. */
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 30_000;
const RANKED_QUEUES: readonly RankedQueue[] = ['solo', 'flex'];

export interface PersonalDeps {
  profile: PlayerProfilePort;
  history: MatchHistoryPort;
  games: GamesRepo;
  ranks: RankRepo;
  clock: Clock;
  logger: Logger;
  /** Tiers the enabled sources can answer, for `tierForFilters`; the MVP default when omitted. */
  supportedTiers?: readonly Tier[];
}

/** Me, my rank and my mastery, as last read from the client. */
export interface PersonalProfile {
  me: Me;
  ranks: Ranks;
  mastery: Mastery[];
  /** When it was read. */
  loadedAt: string;
}

export interface SyncResult {
  /** Games stored by this sync. */
  stored: number;
  /** Games the client listed that were already stored. */
  known: number;
  /** Games whose detail could not be read; the next sync tries them again. */
  failed: number;
}

/** `retrying`: the client did not list my games and will be asked again. */
export type GamesSync = 'loading' | 'retrying' | null;

export interface MatchupRecord {
  wins: number;
  losses: number;
}

export class PersonalService {
  private profile: PersonalProfile | null = null;
  private seen: Record<RankedQueue, SeenRank | null> = { solo: null, flex: null };
  /** Whether the last read of the profile and of the game list failed. */
  private profileFailed = false;
  private listFailed = false;
  private profileLoad: Promise<PersonalProfile | null> | null = null;
  private syncing: Promise<SyncResult> | null = null;
  private readonly recording = new Map<GameId, Promise<boolean>>();
  private readonly listeners = new Set<() => void>();
  private readonly syncListeners = new Set<() => void>();
  private reportedSync: GamesSync = null;

  constructor(private readonly deps: PersonalDeps) {}

  /**
   * Starts following the client: reads my profile and syncs my games every time it connects (and now, if
   * it already is), trying again until it answers, and stores each game when it ends. Returns the way to stop.
   */
  start(client: LeagueClientPort): Unsubscribe {
    void this.loadLastRank();
    void this.deriveAgain();
    let stopCatchUp: Unsubscribe | null = null;
    const offStatus = client.onStatus((status) => {
      stopCatchUp?.();
      stopCatchUp = status === 'connected' ? this.catchUp() : null;
    });
    const offEnded = client.onGameEnded((gameId) => {
      void this.recordFinishedGame(gameId);
    });
    if (client.status() === 'connected') stopCatchUp = this.catchUp();
    return () => {
      stopCatchUp?.();
      offStatus();
      offEnded();
    };
  }

  /** Tells when the profile or the stored games changed. */
  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** What is happening with my games right now. A failed list stays `retrying` until one is answered. */
  gamesSync(): GamesSync {
    if (this.listFailed) return 'retrying';
    return this.syncing || this.recording.size > 0 ? 'loading' : null;
  }

  /** Tells when `gamesSync` changes; apart from `onChange`, as no stored data changed. */
  onGamesSync(listener: () => void): Unsubscribe {
    this.syncListeners.add(listener);
    return () => {
      this.syncListeners.delete(listener);
    };
  }

  /** The last profile read, or null before the first one (client closed). */
  getProfile(): PersonalProfile | null {
    return this.profile ? structuredClone(this.profile) : null;
  }

  /** My rank in each queue as last read from the client, in this run or an earlier one. */
  lastRanks(): Record<RankedQueue, SeenRank | null> {
    return structuredClone(this.seen);
  }

  /** Every change of my rank in a queue Pickwise has seen, oldest first. */
  rankHistory(queue: RankedQueue): Promise<RankSnapshot[]> {
    return this.deps.ranks.history(queue);
  }

  /**
   * Reads me, rank and mastery. A failure (client closed) keeps what was known and returns it, so the
   * app never loses my rank because the client restarted. Calls made together share one read.
   */
  refreshProfile(): Promise<PersonalProfile | null> {
    this.profileLoad ??= this.loadProfile().finally(() => {
      this.profileLoad = null;
    });
    return this.profileLoad.then((profile) => (profile ? structuredClone(profile) : null));
  }

  /** The tier filter for a settings value: `fromRank` follows my Solo/Duo rank (D-003). */
  tierFor(setting: Settings['filters']['tier']): Tier {
    return tierForFilters(setting, this.profile?.ranks.solo ?? null, this.deps.supportedTiers);
  }

  /** My mastery of a champion, for comfort hints only (D-019); null when I have none or it is unknown. */
  masteryOf(championId: ChampionId): Mastery | null {
    const found = this.profile?.mastery.find((m) => m.championId === championId);
    return found ? { ...found } : null;
  }

  /**
   * Stores the games of the client's last-20 list that are not stored yet. Safe to call at any time and
   * often: stored games are never fetched or written again, and calls made together share one run.
   */
  syncRecentGames(): Promise<SyncResult> {
    this.syncing ??= this.runSync().finally(() => {
      this.syncing = null;
      this.reportSync();
    });
    this.reportSync();
    return this.syncing;
  }

  /**
   * Stores one finished game, with my rank after it when it can be read. Idempotent: a game that is stored
   * or being stored is not fetched again, and the game-ended event arriving twice stores it once. Resolves
   * to true when this call stored it. Never throws: a game that cannot be read now is picked up by the next
   * sync.
   */
  recordFinishedGame(gameId: GameId): Promise<boolean> {
    return this.ensureStored(gameId, true);
  }

  /** "vs X: W-L" from my stored games in that role (D-085); `myChampionId` narrows it to games on that champion. */
  matchupRecord(q: {
    role: Role;
    myChampionId?: ChampionId;
    vsChampionId: ChampionId;
  }): Promise<MatchupRecord> {
    return this.deps.games.matchupRecord(q);
  }

  /** Every stored game without its detail, newest first: the idle view's totals. */
  gameSummaries(): Promise<StoredGameSummary[]> {
    return this.deps.games.summaries();
  }

  /** The newest stored games with their details, newest first. */
  recentGames(limit: number): Promise<StoredGame[]> {
    return this.deps.games.recent(limit);
  }

  // ─── Internals ─────────────────────────────────────────────────────────────────────────────────────

  /** Reads my profile and my games, again and again until both answer. Returns the way to give up. */
  private catchUp(): Unsubscribe {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    // A failure of an earlier connection says nothing about this one.
    this.profileFailed = false;
    this.listFailed = false;
    const attempt = async (delayMs: number): Promise<void> => {
      await this.refreshProfile();
      await this.syncRecentGames();
      if (cancelled || !(this.profileFailed || this.listFailed)) return;
      timer = setTimeout(() => void attempt(Math.min(delayMs * 2, RETRY_MAX_MS)), delayMs);
    };
    void attempt(RETRY_FIRST_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }

  private async loadProfile(): Promise<PersonalProfile | null> {
    try {
      const { profile } = this.deps;
      const [me, ranks, mastery] = await Promise.all([
        profile.getMe(),
        profile.getRanks(),
        profile.getMastery(),
      ]);
      this.profile = { me, ranks, mastery, loadedAt: this.deps.clock.now().toISOString() };
      await this.keepRanks(ranks);
      this.profileFailed = false;
      this.emit();
    } catch (error) {
      this.profileFailed = true;
      this.deps.logger.warn(SCOPE, 'Could not read the profile from the client', errorData(error));
    }
    return this.profile;
  }

  private async loadLastRank(): Promise<void> {
    try {
      let found = false;
      for (const queue of RANKED_QUEUES) {
        const stored = await this.deps.ranks.latest(queue);
        // The client may have answered first.
        if (!stored || this.seen[queue]) continue;
        this.seen[queue] = stored;
        found = true;
      }
      if (found) this.emit();
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not read my last seen rank', errorData(error));
    }
  }

  private async keepRanks(ranks: Ranks): Promise<void> {
    const seenAt = this.deps.clock.now().toISOString();
    this.seen = { solo: { rank: ranks.solo, seenAt }, flex: { rank: ranks.flex, seenAt } };
    try {
      for (const queue of RANKED_QUEUES) await this.deps.ranks.record(queue, { rank: ranks[queue], seenAt });
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not save my rank', errorData(error));
    }
  }

  private async runSync(): Promise<SyncResult> {
    const result: SyncResult = { stored: 0, known: 0, failed: 0 };
    let recent;
    try {
      recent = await this.deps.history.listRecent();
      this.listFailed = false;
      this.reportSync();
    } catch (error) {
      this.listFailed = true;
      this.deps.logger.warn(SCOPE, 'Could not list the recent games', errorData(error));
      return result;
    }
    // Oldest first, so an interrupted sync leaves no hole behind the newest stored game.
    const ordered = [...recent].sort((a, b) => a.playedAt.localeCompare(b.playedAt));
    const outdated = await this.outdatedGames(ordered.length);
    for (const summary of ordered) {
      const old = outdated.get(summary.gameId);
      if (old) await this.readAgain(old);
      if (await this.deps.games.has(summary.gameId)) {
        result.known++;
        continue;
      }
      if (await this.ensureStored(summary.gameId, false)) result.stored++;
      else if (await this.deps.games.has(summary.gameId)) result.known++;
      else result.failed++;
    }
    this.deps.logger.info(SCOPE, 'Recent games synced', { ...result });
    return result;
  }

  /** The role and lane opponent are worked out from the detail: redo them when the rules change. */
  private async deriveAgain(): Promise<void> {
    try {
      let changed = 0;
      for (const old of await this.deps.games.recent(Number.MAX_SAFE_INTEGER)) {
        const game = toStoredGame(old.detail, old.rankAfter);
        if (!game || (game.role === old.role && game.laneOpponentId === old.laneOpponentId)) continue;
        await this.deps.games.upsert({ ...old, role: game.role, laneOpponentId: game.laneOpponentId });
        changed++;
      }
      if (changed > 0) this.emit();
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not update the stored games', errorData(error));
    }
  }

  /** Stored games from before Pickwise kept team objectives: the client may still have them. */
  private async outdatedGames(limit: number): Promise<Map<GameId, StoredGame>> {
    const stored = await this.deps.games.recent(limit);
    return new Map(stored.filter((game) => !game.detail.teams).map((game) => [game.gameId, game]));
  }

  /** Replaces the detail only: what was noted when the game ended stays. */
  private async readAgain(old: StoredGame): Promise<void> {
    try {
      const detail = await this.deps.history.getGame(old.gameId);
      await this.deps.games.upsert({ ...old, detail });
      this.emit();
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not read a game again', {
        gameId: old.gameId,
        ...errorData(error),
      });
    }
  }

  /** One store attempt per game at a time, whoever asks (the game-ended event or a sync). */
  private ensureStored(gameId: GameId, justEnded: boolean): Promise<boolean> {
    const running = this.recording.get(gameId);
    if (running) return running;
    const run = this.storeGame(gameId, justEnded).finally(() => {
      this.recording.delete(gameId);
      this.reportSync();
    });
    this.recording.set(gameId, run);
    this.reportSync();
    return run;
  }

  private async storeGame(gameId: GameId, justEnded: boolean): Promise<boolean> {
    try {
      if (await this.deps.games.has(gameId)) return false;
      const detail = await this.deps.history.getGame(gameId);
      const ranks = justEnded ? await this.readRanks() : null;
      const queue = rankedQueue(detail.queueId);
      const game = toStoredGame(detail, ranks && queue ? ranks[queue] : null);
      if (!game) {
        this.deps.logger.warn(SCOPE, 'A game has no participant for me; skipped', { gameId });
        return false;
      }
      await this.deps.games.upsert(game);
      this.emit();
      return true;
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not store a game', { gameId, ...errorData(error) });
      return false;
    }
  }

  /** My ranks right now, also kept as the current ones; null when the client does not answer. */
  private async readRanks(): Promise<Ranks | null> {
    try {
      const ranks = await this.deps.profile.getRanks();
      if (this.profile) this.profile = { ...this.profile, ranks };
      await this.keepRanks(ranks);
      return ranks;
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not read my rank after a game', errorData(error));
      return null;
    }
  }

  private reportSync(): void {
    const sync = this.gamesSync();
    if (sync === this.reportedSync) return;
    this.reportedSync = sync;
    for (const listener of [...this.syncListeners]) listener();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

function errorData(error: unknown): { error: string } {
  return { error: error instanceof Error ? error.message : String(error) };
}
