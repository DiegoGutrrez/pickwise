import type { QueryCapability, SourceCapabilities } from '../../../core/application/ports';
import type { Filters } from '../../../core/domain/types';
import { REGIONS, TIERS } from '../../../core/domain/types';

/**
 * What lolalytics answers, measured on 2026-12-21 (README of the fixtures, external-apis.md):
 * - every tier and region for the tier list, the duos and the role rates;
 * - **matchups ignore the region** (always global), so they answer with `effective.region = WORLD`;
 * - builds: `ep=rune` ignores the region, so the pair is global too;
 * - `patch` is a parameter; without it lolalytics serves the current patch;
 * - no item stats.
 */
const everything: QueryCapability = { tiers: [...TIERS], regions: [...REGIONS], patches: 'any' };
const globalOnly: QueryCapability = {
  tiers: [...TIERS],
  regions: ['WORLD'],
  fixedRegion: 'WORLD',
  patches: 'any',
};

export const LOLALYTICS_CAPABILITIES: SourceCapabilities = {
  queries: {
    tierList: everything,
    matchups: { ...globalOnly, otherLanes: true },
    synergies: everything,
    roleRates: everything,
    builds: globalOnly,
  },
};

/** The filters lolalytics really applies to a request, or null when it cannot answer it (M5, M6). */
export function effectiveFilters(
  capability: QueryCapability | undefined,
  requested: Filters,
): Filters | null {
  if (!capability) return null;
  const tier = capability.tiers.includes(requested.tier) ? requested.tier : capability.fixedTier;
  const region = capability.regions.includes(requested.region) ? requested.region : capability.fixedRegion;
  if (!tier || !region) return null;
  return { tier, region, patch: capability.patches === 'any' ? requested.patch : null };
}
