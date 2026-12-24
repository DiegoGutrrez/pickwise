import type { QueryCapability, SourceCapabilities } from '../../../core/application/ports';
import { REGIONS } from '../../../core/domain/types';
import type { Filters, QueryKind, Region, Role, Tier } from '../../../core/domain/types';
import { UnsupportedQueryError } from '../common/errors';

/**
 * What Blitz answers, as probed on 2026-12-22 (external-apis.md).
 *
 * - Tier list, matchups and synergies: Bronze, Silver, Gold and Platinum+ to Master+, every region. "All ranks" comes back empty.
 * - Builds: Platinum+ and global; the query rejects `tier` and `region`, so any request is answered with that.
 * - Item stats: Platinum+ to Master+ (nothing below, so the other ranks are answered with Platinum+), global;
 *   it is not asked by region.
 * - No query takes a patch: the data is the current patch, and the rows say which (`effective.patch`).
 */
const highRanks: Tier[] = ['PLATINUM_PLUS', 'EMERALD_PLUS', 'DIAMOND_PLUS', 'MASTER_PLUS'];
const ranks: Tier[] = ['BRONZE', 'SILVER', 'GOLD', ...highRanks];
const byRankAndRegion: QueryCapability = { tiers: ranks, regions: [...REGIONS], patches: 'current' };

export const BLITZ_CAPABILITIES: SourceCapabilities = {
  queries: {
    tierList: byRankAndRegion,
    matchups: byRankAndRegion,
    synergies: byRankAndRegion,
    builds: { tiers: [], regions: [], fixedTier: 'PLATINUM_PLUS', fixedRegion: 'WORLD', patches: 'current' },
    itemStats: {
      tiers: highRanks,
      regions: ['WORLD'],
      fixedTier: 'PLATINUM_PLUS',
      fixedRegion: 'WORLD',
      patches: 'current',
    },
  },
};

/**
 * The filters Blitz applies to a request: the requested tier and region when the capability lists them, the
 * capability's fixed one otherwise (which `effective` then reports), or a rejection.
 */
export function resolveFilters(kind: QueryKind, requested: Filters, patch: string | null): Filters {
  const capability: QueryCapability | undefined = BLITZ_CAPABILITIES.queries[kind];
  if (!capability) throw new UnsupportedQueryError('blitz', kind, 'no such query');
  const tier = capability.tiers.includes(requested.tier) ? requested.tier : capability.fixedTier;
  const region: Region | undefined = capability.regions.includes(requested.region)
    ? requested.region
    : capability.fixedRegion;
  if (!tier) throw new UnsupportedQueryError('blitz', kind, `rank ${requested.tier} is not available`);
  if (!region) {
    throw new UnsupportedQueryError('blitz', kind, `region ${requested.region} is not available`);
  }
  return { tier, region, patch };
}

/** Blitz's `individual_position` values; its rows come back as `UTILITY` and `BOTTOM`. */
const POSITION: Record<Role, string> = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MID',
  BOTTOM: 'BOT',
  UTILITY: 'SUPPORT',
};

export function positionParam(role: Role): string {
  return POSITION[role];
}

/** Blitz's tier names; it has none with games for "All ranks". */
const TIER_PARAM: Partial<Record<Tier, string>> = {
  BRONZE: 'BRONZE',
  SILVER: 'SILVER',
  GOLD: 'GOLD',
  PLATINUM_PLUS: 'PLATINUM+',
  EMERALD_PLUS: 'EMERALD+',
  DIAMOND_PLUS: 'DIAMOND+',
  MASTER_PLUS: 'MASTER+',
};

export function tierParam(tier: Tier): string {
  const param = TIER_PARAM[tier];
  if (!param) throw new UnsupportedQueryError('blitz', 'tierList', `no query parameter for ${tier}`);
  return param;
}
