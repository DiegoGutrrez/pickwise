import type {
  ChampionId,
  HealthCheck,
  HealthProblem,
  HealthStatus,
  MergedStat,
  Settings,
  QueryKind,
  SourceId,
} from '../../domain/types';
import type {
  SourceCheckView,
  SourceDetailView,
  SourceHealthDto,
  ThresholdCountsView,
} from '../../../shared/contract';
import { statusOf } from '../data/health';

export const HISTORY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const SEVERITY: HealthStatus[] = ['ok', 'warning', 'broken', 'blocked'];
const worst = (statuses: readonly HealthStatus[]): HealthStatus | null =>
  statuses.reduce<HealthStatus | null>(
    (found, status) =>
      found === null || SEVERITY.indexOf(status) > SEVERITY.indexOf(found) ? status : found,
    null,
  );

/** What a source does for the lists now (D-029, D-031). */
export function sourceRoles(
  settings: Settings['sources'],
  /** Which of the filters in use the source cannot answer as they are, or null. */
  lacks: (source: SourceId) => SourceHealthDto['lacks'],
): Pick<SourceHealthDto, 'source' | 'role' | 'lacks'>[] {
  const enabled = settings.order.filter((source) => settings.enabled[source]);
  return settings.order.map((source) => {
    if (!settings.enabled[source]) return { source, role: 'standby', lacks: null };
    const missing = lacks(source);
    const used = settings.combine ? missing === null : source === enabled[0];
    return { source, role: used ? 'combined' : 'fallback', lacks: missing };
  });
}

/** One source as the header and the settings show it. `history` has the oldest check first. */
export function sourceHealth(
  { source, role, lacks }: Pick<SourceHealthDto, 'source' | 'role' | 'lacks'>,
  enabled: boolean,
  history: readonly HealthCheck[],
  blocked: boolean,
  /** The matches behind its data for the filters in use. */
  games: number | null,
): SourceHealthDto {
  const latestByKind = new Map(history.map((check) => [check.kind, check] as const));
  // A warning with games is an answer to look at; without them the source did not answer.
  const good = history
    .filter((check) => check.status === 'ok' || (check.status === 'warning' && check.games !== null))
    .at(-1);
  return {
    source,
    enabled,
    role,
    lacks,
    status: blocked ? 'blocked' : worst([...latestByKind.values()].map((check) => check.status)),
    lastSuccessAt: good?.checkedAt ?? null,
    games,
  };
}

const CHECKS = ['format', 'consistency', 'agreement', 'freshness'] as const;
const STATES: SourceCheckView['state'][] = ['unchecked', 'good', 'warning', 'broken'];

/** A request that got no answer says nothing about the four checks. */
const unanswered = (check: HealthCheck): HealthProblem | undefined =>
  check.problems.find((p) => p.check === 'blocked' || p.check === 'unavailable');

/** Queries whose win rates can be compared with another source's. */
const COMPARABLE: readonly QueryKind[] = ['tierList', 'matchups', 'synergies'];

/** What one kind of query says about one check. */
function checkOfKind(
  name: SourceCheckView['check'],
  check: HealthCheck,
): { state: SourceCheckView['state']; problem?: HealthProblem } {
  if (unanswered(check)) return { state: 'unchecked' };
  const problems = check.problems.filter((p) => p.check === name);
  // An unreadable answer has no content to look at.
  if (name !== 'format' && check.problems.some((p) => p.check === 'format')) return { state: 'unchecked' };
  if (problems.length === 0) {
    return { state: name === 'agreement' && check.correlation === null ? 'unchecked' : 'good' };
  }
  const state = statusOf(check.kind, problems) === 'broken' ? 'broken' : 'warning';
  // The one that says most: a changed shape over a bad answer, what breaks over what only warns.
  const problem =
    problems.find((p) => p.code === 'fingerprintChanged') ??
    problems.find((p) => statusOf(check.kind, [p]) === 'broken') ??
    problems[0];
  return { state, problem };
}

/**
 * One check over the latest answer of each kind of query: the worst state wins. Between equals, the
 * lowest agreement, or else the newest check.
 */
function sourceCheck(name: SourceCheckView['check'], latest: readonly HealthCheck[]): SourceCheckView {
  const all = latest.map((check) => ({ check, ...checkOfKind(name, check) }));
  const results = all
    .filter((result) => result.state !== 'unchecked')
    .sort(
      (a, b) =>
        STATES.indexOf(b.state) - STATES.indexOf(a.state) ||
        (name === 'agreement' ? (a.check.correlation ?? 1) - (b.check.correlation ?? 1) : 0) ||
        Date.parse(b.check.checkedAt) - Date.parse(a.check.checkedAt),
    );
  const worstResult = results[0];
  // An answer that could be compared and was not: too few champions in common with the main source's.
  const tooFew =
    name === 'agreement' &&
    !worstResult &&
    all.some(
      ({ check }) =>
        COMPARABLE.includes(check.kind) &&
        !unanswered(check) &&
        !check.problems.some((p) => p.check === 'format' || p.check === 'consistency'),
    );
  return {
    check: name,
    state: worstResult?.state ?? 'unchecked',
    code: tooFew ? 'tooFewCommon' : (worstResult?.problem?.code ?? null),
    data: worstResult?.problem?.data ?? {},
    kind: worstResult?.check.kind ?? null,
    checkedAt: worstResult?.check.checkedAt ?? null,
    kinds: results.length,
    correlation: worstResult?.check.correlation ?? null,
  };
}

/** The newest request left without an answer among the latest of each kind; a block comes first. */
function sourceFailure(latest: readonly HealthCheck[]): SourceDetailView['failure'] {
  const failed = latest
    .flatMap((check) => {
      const problem = unanswered(check);
      return problem ? [{ check, problem }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.problem.check === 'blocked') - Number(a.problem.check === 'blocked') ||
        Date.parse(b.check.checkedAt) - Date.parse(a.check.checkedAt),
    )[0];
  return failed
    ? { code: failed.problem.code, kind: failed.check.kind, checkedAt: failed.check.checkedAt }
    : null;
}

/**
 * The four checks and the worst check of each of the last 30 days, today last. `history` has the oldest
 * check first.
 */
export function sourceDetail(history: readonly HealthCheck[], now: Date): SourceDetailView {
  const today = Math.floor(now.getTime() / DAY_MS);
  const latest = [...new Map(history.map((check) => [check.kind, check] as const)).values()];
  return {
    checks: CHECKS.map((name) => sourceCheck(name, latest)),
    failure: sourceFailure(latest),
    history: Array.from({ length: HISTORY_DAYS }, (_, index) => {
      const day = today - (HISTORY_DAYS - 1 - index);
      const status = worst(
        history
          .filter((check) => Math.floor(Date.parse(check.checkedAt) / DAY_MS) === day)
          .map((check) => check.status),
      );
      return status === 'blocked' ? 'broken' : status;
    }),
  };
}

/** What the thresholds do to the data on hand, for the settings. */
export function thresholdCounts(
  thresholds: Settings['thresholds'],
  supports: readonly MergedStat[] | null,
  counters: { stats: readonly MergedStat[]; vsChampionId: ChampionId } | null,
): ThresholdCountsView {
  const common = (stat: MergedStat): boolean =>
    stat.share === null || 100 * stat.share >= thresholds.minSharePct;
  return {
    ...(supports && {
      hotSupports: supports.filter((stat) => common(stat) && stat.baseWr >= thresholds.hotBaseWr).length,
      underMinShare: supports.filter((stat) => !common(stat)).length,
    }),
    ...(counters && {
      realCounters: {
        count: counters.stats.filter((stat) => common(stat) && stat.delta >= thresholds.counterDelta).length,
        vsChampionId: counters.vsChampionId,
      },
    }),
  };
}
