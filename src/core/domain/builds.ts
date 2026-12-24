import type { BuildVariant, ItemId, ItemSetStats } from './types';

/*
 * Which build is recommended (D-090). Always by share of games, never by a number of games, so it works the
 * same on a new patch, for a less played champion and for every role. Variants are compared within one
 * source: every source counts builds its own way.
 */

/** A build variant or a core needs this share of the games to be recommended by its win rate. */
export const MIN_BUILD_SHARE = 0.1;

/**
 * The variant to recommend: the best win rate among those with at least 10% of the games of all the listed
 * variants; the most played one if none gets there. Null without variants.
 */
export function recommendedVariant(variants: readonly BuildVariant[]): BuildVariant | null {
  return bestWithShare(
    variants,
    variants.reduce((sum, variant) => sum + variant.games, 0),
  );
}

/**
 * The core to recommend, by the same rule over the variant's games. The same items in another order are one
 * core (`mergeCoreOrders`).
 */
export function recommendedCore(cores: readonly ItemSetStats[], variantGames: number): ItemSetStats | null {
  return bestWithShare(mergeCoreOrders(cores), variantGames);
}

/** One entry per set of items, with the games of every order added up, shown in the most played order. */
export function mergeCoreOrders(cores: readonly ItemSetStats[]): ItemSetStats[] {
  const bySet = new Map<string, ItemSetStats>();
  for (const core of [...cores].sort((a, b) => b.games - a.games)) {
    const key = [...core.items].sort((a: ItemId, b: ItemId) => a - b).join(',');
    const known = bySet.get(key);
    bySet.set(
      key,
      known === undefined
        ? { items: [...core.items], games: core.games, wins: core.wins }
        : { ...known, games: known.games + core.games, wins: known.wins + core.wins },
    );
  }
  return [...bySet.values()].sort((a, b) => b.games - a.games);
}

function bestWithShare<T extends { games: number; wins: number }>(
  options: readonly T[],
  total: number,
): T | null {
  const byGames = options.filter((o) => o.games > 0).sort((a, b) => b.games - a.games);
  const common = byGames.filter((o) => o.games >= MIN_BUILD_SHARE * total);
  // Sorted by games, so with equal win rates the most played one stays.
  return (
    common.reduce<T | null>(
      (best, next) => (best === null || next.wins / next.games > best.wins / best.games ? next : best),
      null,
    ) ??
    byGames[0] ??
    null
  );
}
