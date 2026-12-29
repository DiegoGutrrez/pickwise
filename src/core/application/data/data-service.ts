/**
 * M6 · Data service (architecture.md). Asks the sources, combines their answers, caches them
 * (stale-while-revalidate, D-047) and records their health (D-022). It never throws to its caller.
 */
import { mergeMatchups, mergeSynergies, mergeTierList } from '../../domain/merge';
import type {
  BuildVariant,
  Filters,
  HealthCheck,
  HealthProblem,
  IsoDateTime,
  ItemStats,
  MergedStat,
  QueryKind,
  RoleRates,
  SourceDataset,
  SourceId,
  Unsubscribe,
} from '../../domain/types';
import {
  cacheKeyToString,
  isSourceFailure,
  type BuildQuery,
  type CacheKey,
  type Clock,
  type DatasetCacheRepo,
  type ItemStatsQuery,
  type Logger,
  type MatchupQuery,
  type RoleRatesQuery,
  type SettingsRepo,
  type SourceHealthRepo,
  type StatsSourcePort,
  type SynergyQuery,
  type TierListQuery,
} from '../ports';
import { consistencyProblems, correlation, gamesOf, MIN_CORRELATION, statusOf } from './health';
import { RequestTimeoutError, requestWithRetry, SourceQueue } from './request-queue';

const SCOPE = 'data';
/** Cached data older than this is refreshed in the background. */
export const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
/** Cache entries and health records older than this are deleted on start (D-066). */
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** A background request is not repeated sooner, so a failing or lagging source is not hammered. */
export const BACKGROUND_RETRY_MS = 5 * 60 * 1000;
/** Combining, how long the other sources are waited for once one good answer is in. */
export const LATE_ANSWER_WAIT_MS = 1_500;

export interface DataServiceDeps {
  sources: readonly StatsSourcePort[];
  cache: DatasetCacheRepo;
  health: SourceHealthRepo;
  settings: SettingsRepo;
  clock: Clock;
  logger: Logger;
}

export interface UsedSource {
  source: SourceId;
  /** What the source really applied; may differ from the requested filters. */
  effective: Filters;
  fetchedAt: IsoDateTime;
  stale: boolean;
}

export type DataResult<T> =
  | {
      status: 'ok';
      data: T[];
      /** The sources behind `data`, in the user's order. */
      sources: UsedSource[];
      /** The oldest of the answers used. */
      fetchedAt: IsoDateTime;
      stale: boolean;
    }
  | { status: 'noData' };

export interface GetOptions {
  /**
   * Manual refresh: ignores the TTL and waits for every source. Not allowed during champ select, where it
   * is a normal query.
   */
  refresh?: boolean;
  /**
   * An extra query the app works without (the idle view's previous patch): its answers are not health
   * checks, so they never change what the header and the data column say about a source. A block still is.
   */
  quiet?: boolean;
  /** Ask only this source (and only if it is enabled). */
  only?: SourceId;
}

export interface DataUpdate {
  /** What got fresher data. */
  key: CacheKey;
}

interface Request<T> {
  kind: QueryKind;
  subject: CacheKey['subject'];
  role: CacheKey['role'];
  otherRole: CacheKey['otherRole'];
  filters: Filters;
  /** Undefined when the source does not implement the query. */
  call: (source: StatsSourcePort) => Promise<SourceDataset<T>> | undefined;
  /** `GetOptions.quiet`. */
  quiet?: boolean;
  /** Absent for the queries that are not merged yet (D-090): the first source in order wins. */
  merge?: (datasets: SourceDataset<T>[]) => unknown[];
}

interface Candidate<T> {
  source: StatsSourcePort;
  key: CacheKey;
  request: Request<T>;
  /** The source other answers are compared with. */
  main: CacheKey;
}

export class DataService {
  private readonly queue = new SourceQueue();
  private readonly inFlight = new Map<string, Promise<SourceDataset<unknown> | null>>();
  private readonly attempts = new Map<string, { at: number; failed: boolean }>();
  private readonly deferred = new Map<string, () => void>();
  private readonly background = new Map<string, Promise<void>>();
  private readonly recording = new Set<Promise<void>>();
  private readonly listeners = new Set<(update: DataUpdate) => void>();
  private readonly blocked = new Set<SourceId>();
  private readonly fingerprints = new Map<string, string>();
  private ready: Promise<void> | null = null;
  private champSelect = false;
  private currentPatch: string | null = null;
  /** Matches behind each source's tier list, per filters (`matchesOf`). */
  private readonly matchCounts = new Map<string, number>();

  constructor(private readonly deps: DataServiceDeps) {}

  /** Prunes old data and reads which sources are blocked. Every query waits for it. */
  start(): Promise<void> {
    this.ready ??= this.load().catch((error: unknown) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  /** The patch the game is on, from the static data. */
  setCurrentPatch(patch: string): void {
    // A new patch is a reason to ask again at once.
    if (this.currentPatch !== null && this.currentPatch !== patch) this.attempts.clear();
    this.currentPatch = patch;
  }

  /** While champ select is on, no cached data is refreshed (D-047); the pending refreshes run after it. */
  setChampSelect(active: boolean): void {
    this.champSelect = active;
    if (active) return;
    const pending = [...this.deferred.values()];
    this.deferred.clear();
    for (const run of pending) run();
  }

  /** Tells when fresher data arrives in the background. */
  subscribe(listener: (update: DataUpdate) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Resolves when no background request is running and every health record is written. */
  async settled(): Promise<void> {
    while (this.background.size > 0 || this.recording.size > 0) {
      await Promise.all([...this.background.values(), ...this.recording]);
    }
  }

  /**
   * The matches behind a source's statistics for these filters, or null when no tier list of theirs has
   * been seen. Every match puts two players in each position, so any position's list counts them all.
   */
  matchesOf(source: SourceId, filters: Filters): number | null {
    return this.matchCounts.get(countKey(source, filters)) ?? null;
  }

  private countMatches(key: CacheKey, dataset: SourceDataset<unknown>): void {
    const { tier, region } = dataset.effective;
    // Data of another rank or region is not of these filters.
    if (key.kind !== 'tierList' || tier !== key.filters.tier || region !== key.filters.region) return;
    const games = gamesOf(dataset);
    if (games !== null) this.matchCounts.set(countKey(key.source, key.filters), Math.round(games / 2));
  }

  blockedSources(): SourceId[] {
    return [...this.blocked];
  }

  /** The user enabled a blocked source again: it may be asked from now on. */
  async unblock(source: SourceId): Promise<void> {
    await this.start();
    const latest = await this.deps.health.latest();
    for (const check of latest) {
      if (check.source !== source || check.status !== 'blocked') continue;
      await this.deps.health.record({
        ...check,
        checkedAt: this.deps.clock.now().toISOString(),
        status: 'ok',
        problems: [],
      });
    }
    this.blocked.delete(source);
    for (const key of [...this.attempts.keys()]) {
      if (key.startsWith(`${source}:`)) this.attempts.delete(key);
    }
  }

  getTierList(q: TierListQuery, options?: GetOptions): Promise<DataResult<MergedStat>> {
    return this.get(
      {
        kind: 'tierList',
        subject: null,
        role: q.role,
        otherRole: null,
        filters: q.filters,
        call: (source) => source.getTierList(q),
        merge: mergeTierList,
      },
      options,
    );
  }

  /** The subject's matchups, merged from the candidate's side (see `mergeMatchups`). */
  getMatchups(q: MatchupQuery, options?: GetOptions): Promise<DataResult<MergedStat>> {
    return this.get(
      {
        kind: 'matchups',
        subject: q.championId,
        role: q.role,
        otherRole: q.opponentRole ?? null,
        filters: q.filters,
        call: (source) => source.getMatchups(q),
        merge: mergeMatchups,
      },
      options,
    );
  }

  getSynergies(q: SynergyQuery, options?: GetOptions): Promise<DataResult<MergedStat>> {
    return this.get(
      {
        kind: 'synergies',
        subject: q.championId,
        role: q.role,
        otherRole: q.allyRole,
        filters: q.filters,
        call: (source) => source.getSynergies(q),
        merge: mergeSynergies,
      },
      options,
    );
  }

  getRoleRates(q: RoleRatesQuery, options?: GetOptions): Promise<DataResult<RoleRates>> {
    return this.get(
      {
        kind: 'roleRates',
        subject: null,
        role: null,
        otherRole: null,
        filters: q.filters,
        call: (source) => source.getRoleRates?.(q),
      },
      options,
    );
  }

  getBuildVariants(q: BuildQuery, options?: GetOptions): Promise<DataResult<BuildVariant>> {
    return this.get(
      {
        kind: 'builds',
        subject: q.championId,
        role: q.role,
        otherRole: null,
        filters: q.filters,
        call: (source) => source.getBuildVariants?.(q),
      },
      options,
    );
  }

  getItemStats(q: ItemStatsQuery, options?: GetOptions): Promise<DataResult<ItemStats>> {
    return this.get(
      {
        kind: 'itemStats',
        subject: q.championId,
        role: q.role,
        otherRole: null,
        filters: q.filters,
        call: (source) => source.getItemStats?.(q),
      },
      options,
    );
  }

  // ─── Choosing the answers ──────────────────────────────────────────────────────────────────────────

  private async get<T, R>(request: Request<T>, options: GetOptions = {}): Promise<DataResult<R>> {
    try {
      await this.start();
      const { sources: settings } = await this.deps.settings.get();
      const candidates = this.candidates({ ...request, quiet: options.quiet ?? false }, settings).filter(
        ({ source }) => options.only === undefined || source.id === options.only,
      );
      const combine = settings.combine && request.merge !== undefined;
      const answers = new Map<SourceId, SourceDataset<T>>();
      await Promise.all(
        candidates.map(async ({ source, key }) => {
          const cached = await this.readCache<T>(key);
          if (cached) answers.set(source.id, cached);
        }),
      );

      const manual = options.refresh === true && !this.champSelect;
      if (answers.size > 0 && !manual) this.revalidate(candidates, answers, combine);
      else await this.fetchAll(candidates, answers, combine, manual);

      const used = this.select(candidates, answers, combine);
      if (used.length === 0) return { status: 'noData' };
      const data = request.merge ? request.merge(used) : used[0]?.rows;
      const sources = used.map((dataset) => ({
        source: dataset.source,
        effective: dataset.effective,
        fetchedAt: dataset.fetchedAt,
        stale: this.isStale(dataset, candidates),
      }));
      return {
        status: 'ok',
        data: data as R[],
        sources,
        fetchedAt: sources.map((s) => s.fetchedAt).sort()[0] as IsoDateTime,
        stale: sources.some((s) => s.stale),
      };
    } catch (error) {
      this.deps.logger.error(SCOPE, `Could not answer ${request.kind}`, errorData(error));
      return { status: 'noData' };
    }
  }

  /** The enabled sources that can answer, in the user's order. */
  private candidates<T>(
    request: Request<T>,
    settings: { order: SourceId[]; enabled: Record<SourceId, boolean> },
  ): Candidate<T>[] {
    const capable = settings.order.flatMap((id) => {
      const source = this.deps.sources.find((s) => s.id === id);
      return source && settings.enabled[id] && canAnswer(source, request, this.currentPatch) ? [source] : [];
    });
    const keyOf = (source: SourceId): CacheKey => ({
      source,
      kind: request.kind,
      subject: request.subject,
      role: request.role,
      otherRole: request.otherRole,
      filters: request.filters,
    });
    return capable.map((source) => ({
      source,
      key: keyOf(source.id),
      request,
      main: keyOf((capable[0] as StatsSourcePort).id),
    }));
  }

  /** The answers to use, out of the ones at hand. */
  private select<T>(
    candidates: Candidate<T>[],
    answers: Map<SourceId, SourceDataset<T>>,
    combine: boolean,
  ): SourceDataset<T>[] {
    const found = candidates.flatMap((candidate) => {
      const dataset = answers.get(candidate.source.id);
      return dataset ? [{ candidate, dataset, expired: this.isExpired(candidate, dataset) }] : [];
    });
    const request = candidates[0]?.request;
    if (!request) return [];
    const matches = ({ dataset }: (typeof found)[number]): boolean => this.matches(dataset, request);
    if (combine) {
      const matching = found.filter(matches);
      const usable = matching.filter((answer) => !answer.expired);
      if (matching.length > 0) return (usable.length > 0 ? usable : matching).map((a) => a.dataset);
    }
    // One answer alone: an expired one only when there is no other.
    const alive = found.filter((answer) => !answer.expired);
    const pool = alive.length > 0 ? alive : found;
    // A fallback that only differs in the patch beats one with another rank or region.
    const best = request.merge
      ? (pool.find(matches) ??
        pool.find(
          ({ dataset: { effective } }) =>
            effective.tier === request.filters.tier && effective.region === request.filters.region,
        ) ??
        pool[0])
      : pool[0];
    return best ? [best.dataset] : [];
  }

  private matches<T>(dataset: SourceDataset<unknown>, request: Request<T>): boolean {
    const { tier, region } = dataset.effective;
    const patch = this.patchOf(dataset, request.kind);
    const wanted = request.filters.patch ?? this.currentPatch;
    return (
      tier === request.filters.tier &&
      region === request.filters.region &&
      (patch === null || wanted === null || patch === wanted)
    );
  }

  /**
   * The patch an answer is from. One that does not say it is from the patch that was asked for, when the
   * source takes one, and otherwise from the one that was current when it was fetched.
   */
  private patchOf(dataset: SourceDataset<unknown>, kind: QueryKind): string | null {
    if (dataset.effective.patch !== null) return dataset.effective.patch;
    const source = this.deps.sources.find((s) => s.id === dataset.source);
    const asked = source?.capabilities.queries[kind]?.patches === 'any' ? dataset.requested.patch : null;
    return asked ?? dataset.currentPatch ?? null;
  }

  /** Older than the TTL, or from a patch that is no longer the current one. */
  private isOld<T>(dataset: SourceDataset<unknown>, request: Request<T>): boolean {
    const age = this.deps.clock.now().getTime() - Date.parse(dataset.fetchedAt);
    if (age > CACHE_TTL_MS) return true;
    const { patch: asked } = request.filters;
    if (asked !== null && asked !== this.currentPatch) return false;
    const patch = this.patchOf(dataset, request.kind);
    return patch !== null && this.currentPatch !== null && patch !== this.currentPatch;
  }

  /** Old, and its source cannot replace it: it is blocked or its last request failed. */
  private isExpired<T>(candidate: Candidate<T>, dataset: SourceDataset<T>): boolean {
    const failed = this.attempts.get(cacheKeyToString(candidate.key))?.failed === true;
    return (failed || this.blocked.has(candidate.source.id)) && this.isOld(dataset, candidate.request);
  }

  private isStale<T>(dataset: SourceDataset<T>, candidates: Candidate<T>[]): boolean {
    const candidate = candidates.find((c) => c.source.id === dataset.source) as Candidate<T>;
    const failed = this.attempts.get(cacheKeyToString(candidate.key))?.failed === true;
    return failed || this.isOld(dataset, candidate.request);
  }

  /** There is something cached: it is served as it is, and what is missing or old is asked for behind. */
  private revalidate<T>(
    candidates: Candidate<T>[],
    answers: Map<SourceId, SourceDataset<T>>,
    combine: boolean,
  ): void {
    const chosen = this.select(candidates, answers, combine)[0];
    for (const candidate of candidates) {
      const cached = answers.get(candidate.source.id);
      if (!cached || this.isOld(cached, candidate.request)) {
        this.fetchBehind(candidate, cached !== undefined, false);
      }
      // Without combining, the sources after a good enough one are only fallbacks: they are left alone.
      if (!combine && chosen && candidate.source.id === chosen.source) {
        if (this.isEnough(candidate, chosen)) break;
      }
    }
  }

  /** Whether, not combining, there is no reason to ask the sources after this one. */
  private isEnough<T>(candidate: Candidate<T>, answer: SourceDataset<T>): boolean {
    const { request } = candidate;
    return (!request.merge || this.matches(answer, request)) && !this.isExpired(candidate, answer);
  }

  /** Nothing cached, or a manual refresh: the sources are asked and waited for. */
  private async fetchAll<T>(
    candidates: Candidate<T>[],
    answers: Map<SourceId, SourceDataset<T>>,
    combine: boolean,
    manual: boolean,
  ): Promise<void> {
    const ask = (candidate: Candidate<T>): Promise<SourceDataset<T> | null> => {
      const id = cacheKeyToString(candidate.key);
      // A source that has just failed is left alone for a while, unless the user asks.
      if (!manual && !this.inFlight.has(id) && this.failedRecently(id)) return Promise.resolve(null);
      return this.fetch(candidate, answers.has(candidate.source.id));
    };
    if (combine) {
      // A manual refresh is there to get everything: it waits for every source.
      await this.askTogether(candidates, answers, ask, manual ? null : LATE_ANSWER_WAIT_MS);
      return;
    }
    for (const candidate of candidates) {
      const fresh = await ask(candidate);
      if (fresh) answers.set(candidate.source.id, fresh);
      const answer = answers.get(candidate.source.id);
      if (answer && this.isEnough(candidate, answer)) return;
    }
  }

  /**
   * Asks every source at once. With `lateWaitMs`, once a matching answer is in the rest get that much more;
   * the ones still running then finish behind and are told to the subscribers.
   */
  private askTogether<T>(
    candidates: Candidate<T>[],
    answers: Map<SourceId, SourceDataset<T>>,
    ask: (candidate: Candidate<T>) => Promise<SourceDataset<T> | null>,
    lateWaitMs: number | null,
  ): Promise<void> {
    return new Promise((resolve) => {
      const pending = new Map<Candidate<T>, Promise<SourceDataset<T> | null>>();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        for (const [candidate, running] of pending) this.follow(candidate, running);
        resolve();
      };
      for (const candidate of candidates) pending.set(candidate, ask(candidate));
      if (pending.size === 0) finish();
      for (const [candidate, running] of pending) {
        void running.then((fresh) => {
          if (done) return;
          pending.delete(candidate);
          if (fresh) {
            answers.set(candidate.source.id, fresh);
            if (lateWaitMs !== null && this.matches(fresh, candidate.request)) {
              timer ??= setTimeout(finish, lateWaitMs);
            }
          }
          if (pending.size === 0) finish();
        });
      }
    });
  }

  // ─── Requests ──────────────────────────────────────────────────────────────────────────────────────

  private fetchBehind<T>(candidate: Candidate<T>, refresh: boolean, manual: boolean): void {
    const id = cacheKeyToString(candidate.key);
    const last = this.attempts.get(id);
    if (!manual && last && this.since(last.at) < BACKGROUND_RETRY_MS) return;
    if (this.blocked.has(candidate.source.id)) return;
    if (refresh && this.champSelect) {
      this.defer(candidate);
      return;
    }
    if (!this.background.has(id)) this.follow(candidate, this.fetch(candidate, refresh));
  }

  /**
   * Keeps a request that nobody is waiting for, and tells the subscribers what it brings. Told from here,
   * not from the request: it may be one somebody else is already waiting for.
   */
  private follow<T>(candidate: Candidate<T>, request: Promise<SourceDataset<T> | null>): void {
    const id = cacheKeyToString(candidate.key);
    if (this.background.has(id)) return;
    const followed = request
      .then((dataset) => {
        if (dataset) this.emit({ key: candidate.key });
      })
      .finally(() => {
        this.background.delete(id);
      });
    this.background.set(id, followed);
  }

  private since(time: number): number {
    return this.deps.clock.now().getTime() - time;
  }

  private failedRecently(id: string): boolean {
    const last = this.attempts.get(id);
    return last !== undefined && last.failed && this.since(last.at) < BACKGROUND_RETRY_MS;
  }

  private defer<T>(candidate: Candidate<T>): void {
    this.deferred.set(cacheKeyToString(candidate.key), () => {
      this.fetchBehind(candidate, true, true);
    });
  }

  /** One request per key at a time, shared by everyone who asks. Null when there is no new answer. */
  private fetch<T>(candidate: Candidate<T>, refresh: boolean): Promise<SourceDataset<T> | null> {
    const id = cacheKeyToString(candidate.key);
    const running = this.inFlight.get(id);
    if (running) return running as Promise<SourceDataset<T> | null>;
    const run = this.perform(candidate, refresh)
      .catch((error: unknown) => {
        this.deps.logger.error(SCOPE, 'A request could not be handled', errorData(error));
        return null;
      })
      .finally(() => {
        this.inFlight.delete(id);
      });
    this.inFlight.set(id, run);
    return run;
  }

  private async perform<T>(candidate: Candidate<T>, refresh: boolean): Promise<SourceDataset<T> | null> {
    const { source, key, request } = candidate;
    const outcome: { dataset: SourceDataset<T> } | { error: unknown } | null = await this.queue.run(
      source.id,
      async () => {
        // Checked here, not when queued: things may have changed while waiting for a slot.
        if (this.blocked.has(source.id)) return null;
        if (refresh && this.champSelect) {
          // Only what is old is left for later: a manual refresh of valid data is dropped.
          const cached = await this.readCache<T>(key);
          if (this.champSelect) {
            if (cached && this.isOld(cached, request)) this.defer(candidate);
            return null;
          }
        }
        const patch = this.currentPatch;
        try {
          const answer = await requestWithRetry(
            () => request.call(source) as Promise<SourceDataset<T>>,
            () => !this.blocked.has(source.id),
          );
          const dataset = patch === null ? answer : { ...answer, currentPatch: patch };
          return { dataset };
        } catch (error) {
          return { error };
        }
      },
    );
    if (!outcome) return null;

    const attempt = (failed: boolean): void => {
      this.attempts.set(cacheKeyToString(key), { at: this.deps.clock.now().getTime(), failed });
    };
    if ('error' in outcome) {
      attempt(true);
      const blocked = isSourceFailure(outcome.error) && outcome.error.sourceFailure === 'blocked';
      if (!request.quiet || blocked) await this.recordFailure(source.id, request.kind, outcome.error);
      return null;
    }

    const { dataset } = outcome;
    const problems = consistencyProblems(request.kind, dataset);
    const valid = problems.length === 0;
    attempt(!valid);
    if (valid) await this.writeCache(key, dataset);
    // Not awaited: it waits for the main source's request, and nobody may wait for this one while it does.
    if (!request.quiet) this.recordBehind(candidate, dataset, problems);
    return valid ? dataset : null;
  }

  private recordBehind<T>(
    candidate: Candidate<T>,
    dataset: SourceDataset<T>,
    problems: HealthProblem[],
  ): void {
    const recorded = this.recordAnswer(candidate, dataset, problems)
      .catch((error: unknown) => {
        this.deps.logger.error(SCOPE, 'Could not check an answer', errorData(error));
      })
      .finally(() => {
        this.recording.delete(recorded);
      });
    this.recording.add(recorded);
  }

  private async recordAnswer<T>(
    candidate: Candidate<T>,
    dataset: SourceDataset<T>,
    consistency: HealthProblem[],
  ): Promise<void> {
    // Taken now, so that a check that waits does not pass for newer than what came after it.
    const checkedAt = this.deps.clock.now().toISOString();
    const current = this.currentPatch;
    const { source, request } = candidate;
    const problems = [...consistency];
    const agreement = consistency.length === 0 ? await this.agreement(candidate, dataset) : null;
    if (agreement !== null && agreement < MIN_CORRELATION) {
      problems.push({ check: 'agreement', code: 'lowCorrelation', data: { correlation: agreement } });
    }
    const { patch } = dataset.effective;
    const wantsCurrent = request.filters.patch === null || request.filters.patch === current;
    if (wantsCurrent && patch !== null && current !== null && patch !== current) {
      problems.push({ check: 'freshness', code: 'oldPatch', data: { patch, current } });
    }
    await this.record(
      {
        source: source.id,
        kind: request.kind,
        problems,
        fingerprint: null,
        correlation: agreement,
        games: gamesOf(dataset),
      },
      checkedAt,
    );
  }

  /** How well an answer agrees with the main source's answer to the same query, when there is one. */
  private async agreement<T>(candidate: Candidate<T>, dataset: SourceDataset<T>): Promise<number | null> {
    if (candidate.main.source === candidate.source.id) return null;
    await this.inFlight.get(cacheKeyToString(candidate.main));
    const main = await this.readCache<T>(candidate.main);
    return main ? correlation(candidate.request.kind, dataset, main) : null;
  }

  private async recordFailure(source: SourceId, kind: QueryKind, error: unknown): Promise<void> {
    this.deps.logger.warn(SCOPE, `${source} failed on ${kind}`, errorData(error));
    const problems: HealthProblem[] = [];
    let fingerprint: string | null = null;
    if (error instanceof RequestTimeoutError) {
      problems.push({ check: 'unavailable', code: 'timeout' });
    } else if (!isSourceFailure(error)) {
      // Not the source's doing (a bug, or a query it rejects): nothing to say about its health.
      return;
    } else if (error.sourceFailure === 'format') {
      problems.push({ check: 'format', code: 'invalidResponse' });
      fingerprint = error.fingerprint ?? null;
      const previous = this.fingerprints.get(`${source}:${kind}`);
      if (fingerprint !== null && previous !== undefined && previous !== fingerprint) {
        problems.push({ check: 'format', code: 'fingerprintChanged', data: { previous } });
      }
    } else {
      const code = error.sourceFailure === 'blocked' ? 'refused' : 'requestFailed';
      const data = error.status === undefined ? {} : { data: { status: error.status } };
      problems.push({ check: error.sourceFailure, code, ...data });
    }
    await this.record({ source, kind, problems, fingerprint, correlation: null, games: null });
  }

  private async record(
    check: Omit<HealthCheck, 'checkedAt' | 'status'>,
    checkedAt: IsoDateTime = this.deps.clock.now().toISOString(),
  ): Promise<void> {
    // Once blocked, a late answer must not replace the record that says so.
    if (this.blocked.has(check.source)) return;
    const status = statusOf(check.kind, check.problems);
    if (status === 'blocked') this.blocked.add(check.source);
    if (check.fingerprint !== null) {
      this.fingerprints.set(`${check.source}:${check.kind}`, check.fingerprint);
    }
    try {
      await this.deps.health.record({ ...check, status, checkedAt });
    } catch (error) {
      this.deps.logger.error(SCOPE, 'Could not save a health record', errorData(error));
    }
  }

  // ─── Storage ───────────────────────────────────────────────────────────────────────────────────────

  private async load(): Promise<void> {
    const before = new Date(this.deps.clock.now().getTime() - RETENTION_MS).toISOString();
    try {
      await Promise.all([this.deps.cache.prune(before), this.deps.health.prune(before)]);
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not prune old data', errorData(error));
    }
    // Not caught: without knowing which sources are blocked, none may be asked.
    for (const check of await this.deps.health.latest()) {
      if (check.status === 'blocked') this.blocked.add(check.source);
      if (check.fingerprint !== null) {
        this.fingerprints.set(`${check.source}:${check.kind}`, check.fingerprint);
      }
    }
  }

  private async readCache<T>(key: CacheKey): Promise<SourceDataset<T> | null> {
    try {
      const dataset = (await this.deps.cache.get<T>(key))?.dataset ?? null;
      if (dataset) this.countMatches(key, dataset);
      return dataset;
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not read the cache', errorData(error));
      return null;
    }
  }

  private async writeCache<T>(key: CacheKey, dataset: SourceDataset<T>): Promise<void> {
    this.countMatches(key, dataset);
    try {
      await this.deps.cache.put(key, dataset);
    } catch (error) {
      this.deps.logger.warn(SCOPE, 'Could not write the cache', errorData(error));
    }
  }

  private emit(update: DataUpdate): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(update);
      } catch (error) {
        this.deps.logger.error(SCOPE, 'A subscriber failed', errorData(error));
      }
    }
  }
}

const countKey = (source: SourceId, { tier, region, patch }: Filters): string =>
  `${source}:${tier}:${region}:${patch ?? ''}`;

/** Whether the source has the query for these filters, as asked or with its fixed ones (M5). */
function canAnswer<T>(source: StatsSourcePort, request: Request<T>, currentPatch: string | null): boolean {
  const capability = source.capabilities.queries[request.kind];
  if (!capability) return false;
  if (request.kind === 'roleRates' && !source.getRoleRates) return false;
  if (request.kind === 'builds' && !source.getBuildVariants) return false;
  if (request.kind === 'itemStats' && !source.getItemStats) return false;
  // An opponent in another lane (the champion sheet): not every source has those matchups.
  const crossLane =
    request.kind === 'matchups' && request.otherRole !== null && request.otherRole !== request.role;
  if (crossLane && !capability.otherLanes) return false;
  const { tier, region, patch } = request.filters;
  if (capability.patches === 'current' && patch !== null && currentPatch !== null && patch !== currentPatch) {
    return false;
  }
  return (
    (capability.tiers.includes(tier) || capability.fixedTier !== undefined) &&
    (capability.regions.includes(region) || capability.fixedRegion !== undefined)
  );
}

function errorData(error: unknown): { error: string } {
  return { error: error instanceof Error ? error.message : String(error) };
}
