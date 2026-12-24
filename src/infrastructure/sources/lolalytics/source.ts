import type {
  BuildQuery,
  Clock,
  Logger,
  MatchupQuery,
  RoleRatesQuery,
  StatsSourcePort,
  SynergyQuery,
  TierListQuery,
} from '../../../core/application/ports';
import type {
  BuildVariant,
  ChampionId,
  ChampionStats,
  Filters,
  MatchupStats,
  QueryKind,
  Role,
  RoleRates,
  SourceDataset,
  SynergyStats,
} from '../../../core/domain/types';
import { ROLES } from '../../../core/domain/types';
import { UnsupportedQueryError } from '../common/errors';
import type { SourceHttp } from '../common/http';
import { createLimiter, limiterForOneQuery } from '../common/limit';
import { effectiveFilters, LOLALYTICS_CAPABILITIES } from './capabilities';
import {
  baseStatsOf,
  calibrationOf,
  mapBuildVariant,
  mapMatchups,
  mapRoleRates,
  mapSynergies,
  mapTierList,
  subjectFromList,
} from './mapping';
import { LANE, REGION_PARAM, TIER_PARAM } from './params';
import {
  buildTeamSchema,
  counterSchema,
  isNotFound,
  itemsetSchema,
  listSchema,
  orNotFound,
  runeSchema,
  type ListResponse,
} from './schemas';
import type { ChampionSlugResolver } from './slugs';

export const LOLALYTICS_BASE_URL = 'https://a1.lolalytics.com/mega/';

/** The limit per source of M6 (architecture.md), here for the HTTP requests themselves. */
const MAX_REQUESTS_IN_FLIGHT = 4;

export interface LolalyticsOptions {
  /** `createSourceHttp({ source: 'lolalytics', ... })`: honest User-Agent, timeout and typed errors. */
  http: SourceHttp;
  clock: Clock;
  logger: Logger;
  /** Champion ID → the slug lolalytics uses in `c=` (see `slugs.ts`). */
  championSlug: ChampionSlugResolver;
  /** Only tests change it. */
  baseUrl?: string;
}

/**
 * The lolalytics adapter (M5): tier list, matchups, duos, role rates and a fallback build, all as counts.
 * Win rates carry the source's bias, reported as `calibration` (its `avgWr − 50`, ≈ 2.2 in Diamond+).
 *
 * One query may need several requests, so the adapter limits them itself (M6): at most 4 in flight for the
 * whole instance.
 */
export function createLolalyticsSource(options: LolalyticsOptions): StatsSourcePort {
  const { http, clock, logger } = options;
  const baseUrl = options.baseUrl ?? LOLALYTICS_BASE_URL;
  const scope = 'sources:lolalytics';
  const slots = createLimiter(MAX_REQUESTS_IN_FLIGHT);

  /**
   * The GETs of one query, each in one of the adapter's slots. The HTTP timeout starts when the request is
   * sent, not while it waits. After one of them fails, those still waiting are not sent.
   */
  function requestsOfOneQuery() {
    const run = limiterForOneQuery(slots);
    return <S extends Parameters<SourceHttp['getJson']>[1]>(target: string, schema: S) =>
      run(() => http.getJson(target, schema));
  }

  type Get = ReturnType<typeof requestsOfOneQuery>;

  /** The request filters of each endpoint, in the order lolalytics' own pages use them. */
  function url(ep: string, filters: Filters, extra: Record<string, string>): string {
    const params = new URLSearchParams({ ep, v: '1' });
    if (ep !== 'list') params.set('p', 'd');
    // Without `patch`, lolalytics answers with the current patch (checked 2026-12-21).
    if (filters.patch) params.set('patch', filters.patch);
    for (const [key, value] of Object.entries(extra)) params.set(key, value);
    params.set('tier', TIER_PARAM[filters.tier]);
    params.set('queue', 'ranked');
    params.set('region', REGION_PARAM[filters.region]);
    return `${baseUrl}?${params.toString()}`;
  }

  async function slugOf(championId: ChampionId, kind: QueryKind): Promise<string> {
    const slug = await options.championSlug(championId);
    if (!slug) throw new UnsupportedQueryError('lolalytics', kind, `unknown champion ${championId}`);
    return slug;
  }

  function checked(kind: QueryKind, requested: Filters): Filters {
    const effective = effectiveFilters(LOLALYTICS_CAPABILITIES.queries[kind], requested);
    if (!effective)
      throw new UnsupportedQueryError(
        'lolalytics',
        kind,
        `no data for ${requested.tier} ${requested.region}`,
      );
    return effective;
  }

  function dataset<T>(
    requested: Filters,
    effective: Filters,
    calibration: number,
    rows: T[],
    extra: Partial<Pick<SourceDataset<T>, 'subject' | 'baseOf'>> = {},
  ): SourceDataset<T> {
    return {
      source: 'lolalytics',
      requested: { ...requested },
      effective,
      fetchedAt: clock.now().toISOString(),
      calibration,
      rows,
      baseOf: extra.baseOf ?? {},
      ...(extra.subject ? { subject: extra.subject } : {}),
    };
  }

  /** `ep=list` of one lane: every champion with its counts. */
  function fetchList(get: Get, role: Role, effective: Filters): Promise<ListResponse> {
    return get(url('list', effective, { lane: LANE[role] }), listSchema);
  }

  /** Answers for a champion lolalytics does not know (a new one): no rows, not a failure. */
  function noData(slug: string, kind: QueryKind): void {
    logger.warn(scope, 'no data for this champion', { kind, slug });
  }

  return {
    id: 'lolalytics',
    capabilities: LOLALYTICS_CAPABILITIES,

    async getTierList(q: TierListQuery): Promise<SourceDataset<ChampionStats>> {
      const effective = checked('tierList', q.filters);
      const list = await fetchList(requestsOfOneQuery(), q.role, effective);
      return dataset(q.filters, effective, calibrationOf(list.avgWr), mapTierList(list, q.role));
    },

    async getMatchups(q: MatchupQuery): Promise<SourceDataset<MatchupStats>> {
      const effective = checked('matchups', q.filters);
      const opponentRole = q.opponentRole ?? q.role;
      const slug = await slugOf(q.championId, 'matchups');
      const extra: Record<string, string> = { c: slug, lane: LANE[q.role] };
      // Without `vslane` lolalytics compares with the same lane.
      if (opponentRole !== q.role) extra['vslane'] = LANE[opponentRole];
      const get = requestsOfOneQuery();
      const response = await get(url('counter', effective, extra), orNotFound(counterSchema));
      if (isNotFound(response)) {
        noData(slug, 'matchups');
        return dataset(q.filters, effective, 0, []);
      }
      const { rows, baseOf, subject, calibration } = mapMatchups(response, {
        championId: q.championId,
        role: q.role,
        opponentRole,
      });
      return dataset(q.filters, effective, calibration, rows, { baseOf, subject });
    },

    async getSynergies(q: SynergyQuery): Promise<SourceDataset<SynergyStats>> {
      const effective = checked('synergies', q.filters);
      if (q.allyRole === q.role) {
        throw new UnsupportedQueryError(
          'lolalytics',
          'synergies',
          'lolalytics has no allies in the champion’s own lane',
        );
      }
      const slug = await slugOf(q.championId, 'synergies');
      // `build-team` has the pairs only. The base stats of the ally and of the subject, which the domain
      // needs for the expected win rate, come from the lane lists (same filters), and so does the calibration.
      const get = requestsOfOneQuery();
      const [team, allies, own] = await Promise.all([
        get(url('build-team', effective, { c: slug, lane: LANE[q.role] }), orNotFound(buildTeamSchema)),
        fetchList(get, q.allyRole, effective),
        fetchList(get, q.role, effective),
      ]);
      const calibration = calibrationOf(own.avgWr);
      if (isNotFound(team)) {
        noData(slug, 'synergies');
        return dataset(q.filters, effective, calibration, []);
      }
      const subject = subjectFromList(own, q.championId, q.role);
      return dataset(q.filters, effective, calibration, mapSynergies(team, q), {
        baseOf: baseStatsOf(allies),
        ...(subject ? { subject } : {}),
      });
    },

    /**
     * Role rates for every champion from the five lane lists (`pctLane`): lolalytics has no endpoint for all
     * champions at once, and the per-champion `stats.lanes` would need one request per champion.
     */
    async getRoleRates(q: RoleRatesQuery): Promise<SourceDataset<RoleRates>> {
      const effective = checked('roleRates', q.filters);
      const get = requestsOfOneQuery();
      const responses = await Promise.all(ROLES.map((role) => fetchList(get, role, effective)));
      const lists = Object.fromEntries(ROLES.map((role, index) => [role, responses[index]])) as Record<
        Role,
        ListResponse
      >;
      return dataset(q.filters, effective, calibrationOf(lists.UTILITY.avgWr), mapRoleRates(lists));
    },

    /** One fallback variant from `ep=rune` and `ep=build-itemset` (global: `ep=rune` ignores the region). */
    async getBuildVariants(q: BuildQuery): Promise<SourceDataset<BuildVariant>> {
      const effective = checked('builds', q.filters);
      const slug = await slugOf(q.championId, 'builds');
      const extra = { c: slug, lane: LANE[q.role] };
      const get = requestsOfOneQuery();
      const [rune, itemset] = await Promise.all([
        get(url('rune', effective, extra), orNotFound(runeSchema)),
        get(url('build-itemset', effective, extra), orNotFound(itemsetSchema)),
      ]);
      if (isNotFound(rune) || isNotFound(itemset)) {
        noData(slug, 'builds');
        return dataset(q.filters, effective, 0, []);
      }
      const variant = mapBuildVariant(rune, itemset, { championId: q.championId, role: q.role });
      return dataset(q.filters, effective, calibrationOf(rune.avgWinRate), [variant]);
    },
  };
}
