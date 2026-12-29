import type {
  Badge,
  BlindSort,
  ChampionId,
  ChampionListEntry,
  CounterSort,
  MergedStat,
  RankedEntry,
  Reliability,
  Settings,
} from './types';

/** Which list is being ranked, and how it is sorted. Duos always sort by win rate (D-019). */
export type RankMode =
  { list: 'counters'; sort: CounterSort } | { list: 'duos' } | { list: 'blind'; sort: BlindSort };

export interface RankOptions {
  /** Champions nobody can pick any more (bans, locks); they are left out. */
  exclude?: ReadonlySet<ChampionId>;
  /**
   * 🧪 A personal score in points per champion (for example from my games on it, WP-09), only used by the
   * blind list's *personal* sort: metric = win rate + personal score. Pass nothing when *Comfort picks* is off.
   */
  personal?: ReadonlyMap<ChampionId, number>;
}

/** 🧪 Reliability bands (section 9): under 200 games low (faded, *low sample*, D-116), under 3,000 medium. */
export const RELIABILITY_BANDS = { medium: 200, high: 3_000 } as const;

export function reliabilityOf(games: number): Reliability {
  if (games >= RELIABILITY_BANDS.high) return 'high';
  if (games >= RELIABILITY_BANDS.medium) return 'medium';
  return 'low';
}

/**
 * Applies the user's settings and lists to merged stats (section 9, D-012, D-019, D-020, D-028):
 * 1. leaves out excluded champions, hidden ones (unless *show hidden* is on) and rows under the minimum share
 *    of the games (D-088; a row whose share is unknown stays);
 * 2. reliability from the games, and the badges: hot (base WR ≥ threshold), real counter (delta ≥
 *    threshold, counters only), favorite, penalized, low sample (low reliability);
 * 3. sortScore = the metric of the list: the shown win rate, the delta (*Real counter*), the pick rate in percent or the win rate plus the personal score;
 * 4. sorts by sortScore, then by games, then by champion ID (so equal rows keep a stable order).
 * Favorite and penalized are labels only: they never change the numbers or the order (D-086).
 */
export function rank(
  stats: readonly MergedStat[],
  settings: Settings,
  lists: readonly ChampionListEntry[],
  mode: RankMode,
  options: RankOptions = {},
): RankedEntry[] {
  const listOf = listsByChampion(lists);
  const { thresholds, display } = settings;
  const out: RankedEntry[] = [];
  for (const stat of stats) {
    if (options.exclude?.has(stat.championId)) continue;
    const entry = listOf.get(stat.championId);
    if (entry?.list === 'hidden' && !display.showHidden) continue;
    if (stat.share !== null && 100 * stat.share < thresholds.minSharePct) continue;

    const reliability = reliabilityOf(stat.games);
    const badges = badgesOf(stat, entry, thresholds, mode.list === 'counters');
    if (reliability === 'low') badges.push('lowSample');

    out.push({ stat, reliability, badges, sortScore: metricOf(stat, mode, options) });
  }
  return out.sort(
    (a, b) =>
      b.sortScore - a.sortScore || b.stat.games - a.stat.games || a.stat.championId - b.stat.championId,
  );
}

/** The badges of a champion; *real counter* only when the stat is of a matchup. */
export function badgesOf(
  stat: Pick<MergedStat, 'baseWr' | 'delta'>,
  entry: ChampionListEntry | undefined,
  thresholds: Settings['thresholds'],
  matchup: boolean,
): Badge[] {
  const badges: Badge[] = [];
  if (stat.baseWr >= thresholds.hotBaseWr) badges.push('hot');
  if (matchup && stat.delta >= thresholds.counterDelta) badges.push('counter');
  if (entry?.list === 'favorite') badges.push('favorite');
  if (entry?.list === 'penalized') badges.push('penalized');
  return badges;
}

/** The personal lists by champion. A champion is in one list at most; should it appear twice, the first counts. */
export function listsByChampion(lists: readonly ChampionListEntry[]): Map<ChampionId, ChampionListEntry> {
  const out = new Map<ChampionId, ChampionListEntry>();
  for (const entry of lists) if (!out.has(entry.championId)) out.set(entry.championId, entry);
  return out;
}

function metricOf(stat: MergedStat, mode: RankMode, options: RankOptions): number {
  if (mode.list === 'counters' && mode.sort === 'realCounter') return stat.delta;
  if (mode.list === 'blind' && mode.sort === 'pickRate') return 100 * (stat.pickRate ?? 0);
  if (mode.list === 'blind' && mode.sort === 'personal')
    return stat.wr + (options.personal?.get(stat.championId) ?? 0);
  return stat.wr;
}
