/** The checks on a source's answer (D-022). Pure: the data service records their result. */
import { calibratedWr } from '../../domain/merge';
import type {
  ChampionId,
  Counts,
  HealthProblem,
  HealthStatus,
  QueryKind,
  SourceDataset,
  Tier,
} from '../../domain/types';

/** Fewer rows than this and the answer is not usable (D-008). */
export const MIN_ROWS: Record<QueryKind, number> = {
  tierList: 10,
  matchups: 5,
  synergies: 3,
  roleRates: 10,
  builds: 1,
  itemStats: 1,
};
/** Rows with fewer games are too noisy for the range and agreement checks. */
export const MIN_CHECK_GAMES = 300;
export const WIN_RATE_RANGE = [30, 70] as const;
/** Off-meta picks are really that far out (D-106): only a bigger share of the rows means bad data. */
export const MAX_OUT_OF_RANGE_SHARE = 0.05;
export const CALIBRATION_RANGE = [-1, 4] as const;
/** lolalytics' average is well under 50 in these ranks, so its bias there is negative (D-121). */
export const LOW_RANK_CALIBRATION_RANGE = [-3, 4] as const;
const LOW_RANKS: readonly Tier[] = ['BRONZE', 'SILVER'];
export const MIN_CORRELATION = 0.85;
/** A correlation over fewer common champions says nothing. */
export const MIN_COMMON_ROWS = 5;

type AnyRow = Partial<Counts> & { championId?: ChampionId; opponentId?: ChampionId; allyId?: ChampionId };

/** Win rates are only comparable in these queries: builds and items are legitimately extreme. */
const hasPairWinRates = (kind: QueryKind): boolean =>
  kind === 'tierList' || kind === 'matchups' || kind === 'synergies';

/** Why the content of an answer cannot be used; empty when it can. */
export function consistencyProblems(kind: QueryKind, dataset: SourceDataset<unknown>): HealthProblem[] {
  const problems: HealthProblem[] = [];
  const rows = dataset.rows as AnyRow[];
  const add = (code: string, data: NonNullable<HealthProblem['data']>): void => {
    problems.push({ check: 'consistency', code, data });
  };
  if (rows.length < MIN_ROWS[kind]) add('tooFewRows', { rows: rows.length, min: MIN_ROWS[kind] });
  const [minCalibration, maxCalibration] = LOW_RANKS.includes(dataset.effective.tier)
    ? LOW_RANK_CALIBRATION_RANGE
    : CALIBRATION_RANGE;
  if (!(dataset.calibration >= minCalibration && dataset.calibration <= maxCalibration)) {
    add('calibrationOutOfRange', { calibration: dataset.calibration });
  }
  if (hasPairWinRates(kind)) {
    const [min, max] = WIN_RATE_RANGE;
    const rates = [...winRates(dataset).values()];
    const out = rates.filter((wr) => !(wr >= min && wr <= max)).length;
    if (out > rates.length * MAX_OUT_OF_RANGE_SHARE) add('winRateOutOfRange', { rows: out });
  }
  return problems;
}

/** Pearson correlation of the calibrated win rates of two answers to one query, or null. */
export function correlation(
  kind: QueryKind,
  dataset: SourceDataset<unknown>,
  main: SourceDataset<unknown>,
): number | null {
  if (!hasPairWinRates(kind)) return null;
  const mine = winRates(dataset);
  const theirs = winRates(main);
  const pairs = [...mine].flatMap(([id, x]) => {
    const y = theirs.get(id);
    return y === undefined ? [] : [[x, y] as const];
  });
  if (pairs.length < MIN_COMMON_ROWS) return null;
  const meanX = pairs.reduce((sum, [x]) => sum + x, 0) / pairs.length;
  const meanY = pairs.reduce((sum, [, y]) => sum + y, 0) / pairs.length;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (const [x, y] of pairs) {
    cov += (x - meanX) * (y - meanY);
    varX += (x - meanX) ** 2;
    varY += (y - meanY) ** 2;
  }
  return varX > 0 && varY > 0 ? cov / Math.sqrt(varX * varY) : null;
}

/** The games behind an answer: the subject's when the source gives them, else the rows'. */
export function gamesOf(dataset: SourceDataset<unknown>): number | null {
  if (dataset.subject) return dataset.subject.games;
  const rows = dataset.rows as AnyRow[];
  if (rows.every((row) => row.games === undefined)) return null;
  return rows.reduce((sum, row) => sum + (row.games ?? 0), 0);
}

/** Queries about one champion, where a source may honestly have few rows or none. */
const ABOUT_ONE_CHAMPION: readonly QueryKind[] = ['matchups', 'synergies', 'builds', 'itemStats'];

export function statusOf(kind: QueryKind, problems: readonly HealthProblem[]): HealthStatus {
  if (problems.some((p) => p.check === 'blocked')) return 'blocked';
  const breaks = (p: HealthProblem): boolean =>
    p.check === 'format' ||
    (p.check === 'consistency' && !(p.code === 'tooFewRows' && ABOUT_ONE_CHAMPION.includes(kind)));
  if (problems.some(breaks)) return 'broken';
  return problems.length > 0 ? 'warning' : 'ok';
}

/** Calibrated win rate per champion, for the rows with enough games. */
function winRates(dataset: SourceDataset<unknown>): Map<ChampionId, number> {
  const out = new Map<ChampionId, number>();
  for (const row of dataset.rows as AnyRow[]) {
    const id = row.opponentId ?? row.allyId ?? row.championId;
    const { games = 0, wins = 0 } = row;
    if (id === undefined || games < MIN_CHECK_GAMES) continue;
    const wr = calibratedWr({ games, wins }, dataset.calibration);
    if (wr !== null) out.set(id, wr);
  }
  return out;
}
