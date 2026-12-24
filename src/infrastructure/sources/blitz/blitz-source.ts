import type {
  BuildQuery,
  Clock,
  ItemStatsQuery,
  Logger,
  MatchupQuery,
  StatsSourcePort,
  SynergyQuery,
  TierListQuery,
} from '../../../core/application/ports';
import type {
  BuildVariant,
  ChampionStats,
  Filters,
  ItemStats,
  MatchupStats,
  QueryKind,
  SourceDataset,
  SynergyStats,
} from '../../../core/domain/types';
import { createSourceHttp, UnsupportedQueryError, type FetchLike, type SourceHttp } from '../common';
import { BLITZ_CAPABILITIES, positionParam, resolveFilters, tierParam } from './capabilities';
import { mapBuilds, mapItemStats, mapMatchups, mapSynergies, mapTierList, type Mapped } from './mapping';
import {
  buildsResponse,
  itemStatsResponse,
  matchupsResponse,
  synergiesResponse,
  tierListResponse,
} from './schemas';

export const BLITZ_BASE_URL = 'https://data.v2.iesdev.com/api/v1/query_objects/prod/lol';
const QUEUE = 'RANKED_SOLO_5X5';

export interface BlitzSourceOptions {
  logger: Logger;
  appVersion: string;
  clock?: Clock;
  /** Injected in tests; the global `fetch` otherwise. */
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Tests only. */
  baseUrl?: string;
  /** Tests only: replaces the HTTP helper altogether. */
  http?: SourceHttp;
}

/**
 * The Blitz adapter (M5, D-020): counts only (`games`, `wins`), calibration 0 (D-009). Blitz's own scores,
 * tiers and rankings are never read. Requests outside `capabilities` are rejected before any request.
 */
export function createBlitzSource(options: BlitzSourceOptions): StatsSourcePort {
  const http =
    options.http ??
    createSourceHttp({
      source: 'blitz',
      appVersion: options.appVersion,
      logger: options.logger,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
  const baseUrl = options.baseUrl ?? BLITZ_BASE_URL;
  const now = () => (options.clock?.now() ?? new Date()).toISOString();

  const url = (query: string, params: Record<string, string | number>): string =>
    `${baseUrl}/${query}?${Object.entries(params)
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&')}`;

  /** The dataset around mapped rows: the effective filters say the patch the rows are really from. */
  function dataset<T>(
    kind: QueryKind,
    requested: Filters,
    applied: Filters,
    mapped: { rows: T[]; patch: string | null } & Partial<Pick<Mapped<T>, 'subject' | 'baseOf'>>,
  ): SourceDataset<T> {
    const result: SourceDataset<T> = {
      source: 'blitz',
      requested: { ...requested },
      effective: { ...applied, patch: mapped.patch },
      fetchedAt: now(),
      calibration: 0,
      rows: mapped.rows,
      baseOf: mapped.baseOf ?? {},
    };
    if (mapped.subject) result.subject = mapped.subject;
    options.logger.debug('sources:blitz', 'answered', { kind, rows: mapped.rows.length });
    return result;
  }

  return {
    id: 'blitz',
    capabilities: BLITZ_CAPABILITIES,

    async getTierList(q: TierListQuery): Promise<SourceDataset<ChampionStats>> {
      const applied = resolveFilters('tierList', q.filters, null);
      const response = await http.getJson(
        url('champion_postmatch_stats', {
          queue_id: QUEUE,
          tier: tierParam(applied.tier),
          individual_position: positionParam(q.role),
          region: applied.region,
        }),
        tierListResponse,
      );
      return dataset('tierList', q.filters, applied, mapTierList(response.data, q.role));
    },

    async getMatchups(q: MatchupQuery): Promise<SourceDataset<MatchupStats>> {
      const applied = resolveFilters('matchups', q.filters, null);
      // Blitz's matchups are lane matchups: the opponent is always in the subject's own role.
      const opponentRole = q.opponentRole ?? q.role;
      if (opponentRole !== q.role) {
        throw new UnsupportedQueryError('blitz', 'matchups', 'only lane opponents (the same role)');
      }
      const response = await http.getJson(
        url('champion_matchups_stats', {
          champion_id: q.championId,
          queue_id: QUEUE,
          tier: tierParam(applied.tier),
          individual_position: positionParam(q.role),
          region: applied.region,
        }),
        matchupsResponse,
      );
      return dataset(
        'matchups',
        q.filters,
        applied,
        mapMatchups(response.data, q.championId, q.role, opponentRole),
      );
    },

    /** Works from either side: a support with its bot laners, or an ADC with its supports (D-020). */
    async getSynergies(q: SynergyQuery): Promise<SourceDataset<SynergyStats>> {
      const applied = resolveFilters('synergies', q.filters, null);
      if (q.allyRole === q.role) {
        throw new UnsupportedQueryError('blitz', 'synergies', 'allies are in another role');
      }
      const response = await http.getJson(
        url('champion_synergies_stats_unlimited', {
          champion_id: q.championId,
          queue_id: QUEUE,
          tier: tierParam(applied.tier),
          individual_position: positionParam(q.role),
          region: applied.region,
          ally_individual_position: positionParam(q.allyRole),
        }),
        synergiesResponse,
      );
      return dataset(
        'synergies',
        q.filters,
        applied,
        mapSynergies(response.data, q.championId, q.role, q.allyRole),
      );
    },

    /** Never by matchup (D-030); Platinum+ and global, whatever the filters ask. */
    async getBuildVariants(q: BuildQuery): Promise<SourceDataset<BuildVariant>> {
      const applied = resolveFilters('builds', q.filters, null);
      const response = await http.getJson(
        url('champion_builds_tags', {
          champion_id: q.championId,
          queue_id: QUEUE,
          individual_position: positionParam(q.role),
        }),
        buildsResponse,
      );
      const mapped = mapBuilds(response.data, q.championId, q.role);
      if (mapped.skipped.length > 0) {
        options.logger.warn('sources:blitz', 'variants without a complete rune page were left out', {
          championId: q.championId,
          count: mapped.skipped.length,
        });
      }
      return dataset('builds', q.filters, applied, { rows: mapped.rows, patch: mapped.patch });
    },

    /** The win rate before and after buying each item (WRI), Diamond+ and global. */
    async getItemStats(q: ItemStatsQuery): Promise<SourceDataset<ItemStats>> {
      const applied = resolveFilters('itemStats', q.filters, null);
      const response = await http.getJson(
        url('champion_item_stats', {
          champion_id: q.championId,
          queue_id: QUEUE,
          tier: tierParam(applied.tier),
          individual_position: positionParam(q.role),
        }),
        itemStatsResponse,
      );
      return dataset('itemStats', q.filters, applied, mapItemStats(response.data, q.championId, q.role));
    },
  };
}
