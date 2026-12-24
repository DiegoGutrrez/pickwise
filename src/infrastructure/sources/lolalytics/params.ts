import type { Region, Role, Tier } from '../../../core/domain/types';

/** lolalytics' lane names. */
export const LANE: Record<Role, string> = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'middle',
  BOTTOM: 'bottom',
  UTILITY: 'support',
};

export const ROLE_OF_LANE: Record<string, Role> = Object.fromEntries(
  Object.entries(LANE).map(([role, lane]) => [lane, role as Role]),
);

/** `tier=` values; all of them answered in the 2026-12-21 probe. */
export const TIER_PARAM: Record<Tier, string> = {
  ALL: 'all',
  BRONZE: 'bronze',
  SILVER: 'silver',
  GOLD: 'gold',
  PLATINUM_PLUS: 'platinum_plus',
  EMERALD_PLUS: 'emerald_plus',
  DIAMOND_PLUS: 'diamond_plus',
  MASTER_PLUS: 'master_plus',
};

/** `region=` values (`all` is global). */
export const REGION_PARAM: Record<Region, string> = {
  WORLD: 'all',
  EUW: 'euw',
  EUNE: 'eune',
  NA: 'na',
  KR: 'kr',
};

/** Order of the paths in `ep=rune`'s `page.pri` / `page.sec` (checked against the rune IDs of the fixtures). */
export const RUNE_STYLE_BY_INDEX = [8000, 8100, 8200, 8400, 8300] as const;
