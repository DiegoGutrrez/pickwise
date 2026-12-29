import { reliabilityOf } from './rank';
import type { ChampionId, MergedStat } from './types';

/*
 * What the champion sheet adds to the lists (D-163): the champion's best and worst opponents and allies, and
 * where it stands among those of its role.
 */

/** How many champions each of the best and worst lists shows. */
export const SHEET_LIST_SIZE = 4;

export interface SheetRow {
  championId: ChampionId;
  /** The sheet champion's win rate against it, or with it, in percent. */
  winRate: number;
}

export interface SheetExtremes {
  best: SheetRow[];
  /** The worst first. */
  worst: SheetRow[];
}

export interface ExtremesOptions {
  minSharePct: number;
  /** Banned champions: nobody can face them or play with them. */
  exclude: ReadonlySet<ChampionId>;
  /** The figure the team columns show for a champion, so both say the same. */
  pinned?: readonly SheetRow[];
}

/**
 * Best and worst allies from the champion's synergies, or opponents from its matchups with `against` (they
 * come from the opponent's side, so they are turned round). Rows with few games are left out: at the two
 * ends of a list they would be mostly noise. No champion is in both lists.
 */
export function sheetExtremes(
  stats: readonly MergedStat[],
  relation: 'against' | 'with',
  { minSharePct, exclude, pinned = [] }: ExtremesOptions,
): SheetExtremes {
  const fixed = new Map(pinned.map((row) => [row.championId, row.winRate]));
  const rows = stats
    .filter(
      (stat) =>
        !exclude.has(stat.championId) &&
        reliabilityOf(stat.games) !== 'low' &&
        (stat.share === null || 100 * stat.share >= minSharePct),
    )
    .map(({ championId, wr }) => ({
      championId,
      winRate: fixed.get(championId) ?? (relation === 'against' ? 100 - wr : wr),
    }))
    .sort((a, b) => b.winRate - a.winRate || a.championId - b.championId);
  const best = rows.slice(0, SHEET_LIST_SIZE);
  return { best, worst: rows.slice(best.length).slice(-SHEET_LIST_SIZE).reverse() };
}

/** Its win rate and place by win rate among the champions of the tier list; null when it is not there. */
export function standingOf(
  tierList: readonly MergedStat[],
  championId: ChampionId,
  minSharePct: number,
): { winRate: number; position: number; of: number } | null {
  const own = tierList.find((stat) => stat.championId === championId);
  if (!own) return null;
  const others = tierList.filter(
    (stat) => stat !== own && (stat.share === null || 100 * stat.share >= minSharePct),
  );
  return {
    winRate: own.wr,
    position: 1 + others.filter((stat) => stat.wr > own.wr).length,
    of: others.length + 1,
  };
}
