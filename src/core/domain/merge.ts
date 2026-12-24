import type {
  ChampionId,
  ChampionStats,
  Counts,
  MatchupStats,
  MergedStat,
  SourceDataset,
  SourceId,
  SynergyStats,
} from './types';

/*
 * Merging sources (architecture.md section 9, D-009, D-029). Every win rate is calibrated first:
 * wr' = 100 · wins / games − c_s. Per source, the matchup (or synergy) advantage is the calibrated win rate
 * minus the one expected from both champions' base strength in that same source; the advantages are
 * combined with a games-weighted mean, and the sample is the largest one, never the sum (D-009).
 *
 * The base win rates are weighted with the same weights (the games of the candidate's row in each source),
 * so the shown win rate equals the games-weighted mean of the calibrated win rates. When a source does not
 * give a champion's base, the weighted mean of the other sources' bases stands in for it (calibrated
 * bases are comparable across sources); when none gives it, 50% (no information) does.
 */

/** The calibrated win rate in percent (wr' = 100 · wins / games − c_s), or null without games. */
export function calibratedWr(counts: Counts, calibration: number): number | null {
  if (!(counts.games > 0)) return null;
  return (100 * counts.wins) / counts.games - calibration;
}

/**
 * Counters (candidate C against the enemy support E). `datasets` are E's matchups, one per source, with E
 * as the subject; each row is flipped to the candidate's side: wr'(C vs E) = 100 − wr'(E vs C).
 * expected = 50 + (base(C) − 50) − (base(E) − 50); shown = expected + delta.
 */
export function mergeMatchups(datasets: readonly SourceDataset<MatchupStats>[]): MergedStat[] {
  return mergePairs(
    datasets.map((dataset) => ({
      dataset,
      rows: dataset.rows.map((row) => ({ candidateId: row.opponentId, counts: row })),
    })),
    'against',
  );
}

/**
 * Duos (candidate C with my bot laner A). `datasets` are A's synergies, one per source, with A as the
 * subject; the row's win rate is already the candidate's: they play on the same team.
 * expected = 50 + (base(C) − 50) + (base(A) − 50); shown = expected + delta.
 */
export function mergeSynergies(datasets: readonly SourceDataset<SynergyStats>[]): MergedStat[] {
  return mergePairs(
    datasets.map((dataset) => ({
      dataset,
      rows: dataset.rows.map((row) => ({ candidateId: row.allyId, counts: row })),
    })),
    'with',
  );
}

/**
 * The tier list of a role (the blind list): per champion, the games-weighted mean of the calibrated win
 * rates. `baseWr` is that same win rate and `delta` is 0 (there is no opponent); the pick rate is the
 * games-weighted mean of the sources that give it.
 */
export function mergeTierList(datasets: readonly SourceDataset<ChampionStats>[]): MergedStat[] {
  const byChampion = new Map<
    ChampionId,
    { source: SourceId; games: number; share: number; wr: number; pickRate?: number }[]
  >();
  for (const dataset of datasets) {
    const byId = sumByChampion(dataset.rows.map((r) => ({ candidateId: r.championId, counts: r })));
    const roleGames = [...byId.values()].reduce((sum, row) => sum + row.games, 0);
    for (const [championId, row] of byId) {
      const wr = calibratedWr(row, dataset.calibration);
      if (wr === null) continue;
      const pickRate = dataset.rows.find(
        (r) => r.championId === championId && r.pickRate !== undefined,
      )?.pickRate;
      const list = byChampion.get(championId) ?? [];
      list.push({
        source: dataset.source,
        games: row.games,
        share: row.games / roleGames,
        wr,
        ...(pickRate === undefined ? {} : { pickRate }),
      });
      byChampion.set(championId, list);
    }
  }
  const out: MergedStat[] = [];
  for (const [championId, perSource] of byChampion) {
    const wr = weightedMean(perSource.map((s) => ({ value: s.wr, weight: s.games }))) as number;
    const pickRate = weightedMean(
      perSource.flatMap((s) => (s.pickRate === undefined ? [] : [{ value: s.pickRate, weight: s.games }])),
    );
    out.push({
      championId,
      wr,
      baseWr: wr,
      delta: 0,
      games: Math.max(...perSource.map((s) => s.games)),
      share: weightedMean(perSource.map((s) => ({ value: s.share, weight: s.games }))),
      ...(pickRate === null ? {} : { pickRate }),
      perSource: perSource.map((s) => ({ source: s.source, games: s.games, wr: s.wr, delta: 0 })),
    });
  }
  return out.sort((a, b) => a.championId - b.championId);
}

interface PairRow {
  candidateId: ChampionId;
  counts: Counts;
}

interface PairInput {
  dataset: SourceDataset<MatchupStats> | SourceDataset<SynergyStats>;
  rows: PairRow[];
}

interface SourceRow {
  source: SourceId;
  games: number;
  /** The row's games out of all the subject's games; null when the source does not give the subject's. */
  share: number | null;
  /** The candidate's calibrated win rate in the pair. */
  wr: number;
  candidateBase: number | null;
  subjectBase: number | null;
}

function mergePairs(inputs: PairInput[], relation: 'against' | 'with'): MergedStat[] {
  const byCandidate = new Map<ChampionId, SourceRow[]>();
  for (const { dataset, rows } of inputs) {
    const c = dataset.calibration;
    const subjectId = dataset.subject?.championId ?? null;
    const subjectBase = dataset.subject === undefined ? null : calibratedWr(dataset.subject, c);
    const subjectGames = dataset.subject?.games ?? 0;
    for (const [candidateId, counts] of sumByChampion(rows)) {
      if (candidateId === subjectId) continue;
      const subjectWr = calibratedWr(counts, c);
      if (subjectWr === null) continue;
      const base = dataset.baseOf[candidateId];
      const list = byCandidate.get(candidateId) ?? [];
      list.push({
        source: dataset.source,
        games: counts.games,
        share: subjectGames > 0 ? counts.games / subjectGames : null,
        wr: relation === 'against' ? 100 - subjectWr : subjectWr,
        candidateBase: base === undefined ? null : calibratedWr(base, c),
        subjectBase,
      });
      byCandidate.set(candidateId, list);
    }
  }

  const sign = relation === 'against' ? -1 : 1;
  const out: MergedStat[] = [];
  for (const [championId, rows] of byCandidate) {
    const pooledCandidate = pooledBase(rows, (row) => row.candidateBase);
    const pooledSubject = pooledBase(rows, (row) => row.subjectBase);
    const perSource = rows.map((row) => {
      const candidateBase = row.candidateBase ?? pooledCandidate;
      const subjectBase = row.subjectBase ?? pooledSubject;
      const expected = 50 + (candidateBase - 50) + sign * (subjectBase - 50);
      return { ...row, candidateBase, subjectBase, delta: row.wr - expected };
    });
    const weights = perSource.map((row) => row.games);
    const delta = weightedMean(
      perSource.map((row, i) => ({ value: row.delta, weight: weights[i] as number })),
    ) as number;
    const baseC = weightedMean(
      perSource.map((row, i) => ({ value: row.candidateBase, weight: weights[i] as number })),
    ) as number;
    const baseS = weightedMean(
      perSource.map((row, i) => ({ value: row.subjectBase, weight: weights[i] as number })),
    ) as number;
    out.push({
      championId,
      wr: 50 + (baseC - 50) + sign * (baseS - 50) + delta,
      baseWr: baseC,
      delta,
      games: Math.max(...weights),
      share: weightedMean(
        rows.flatMap((row) => (row.share === null ? [] : [{ value: row.share, weight: row.games }])),
      ),
      perSource: perSource.map((row) => ({
        source: row.source,
        games: row.games,
        wr: row.wr,
        delta: row.delta,
      })),
    });
  }
  return out.sort((a, b) => a.championId - b.championId);
}

/** The games-weighted mean of the bases the sources give, or 50 (no information) when none does. */
function pooledBase(rows: SourceRow[], pick: (row: SourceRow) => number | null): number {
  const known = rows.flatMap((row) => {
    const value = pick(row);
    return value === null ? [] : [{ value, weight: row.games }];
  });
  return weightedMean(known) ?? 50;
}

/** Sums the counts of rows for the same champion (a source listing a champion twice, say in two roles). */
function sumByChampion(rows: PairRow[]): Map<ChampionId, Counts> {
  const out = new Map<ChampionId, Counts>();
  for (const { candidateId, counts } of rows) {
    const sum = out.get(candidateId) ?? { games: 0, wins: 0 };
    out.set(candidateId, { games: sum.games + counts.games, wins: sum.wins + counts.wins });
  }
  return out;
}

function weightedMean(values: { value: number; weight: number }[]): number | null {
  let sum = 0;
  let weights = 0;
  for (const { value, weight } of values) {
    if (!(weight > 0)) continue;
    sum += value * weight;
    weights += weight;
  }
  return weights > 0 ? sum / weights : null;
}
