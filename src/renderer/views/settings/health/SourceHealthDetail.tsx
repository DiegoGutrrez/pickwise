import { useTranslation } from 'react-i18next';
import type { AppState, SourceId } from '../../../../shared/contract';
import { useWhen } from './when';
import './health.css';

type Detail = NonNullable<AppState['sourceDetails']>[SourceId];
type Check = NonNullable<Detail>['checks'][number];

const NAMES = ['format', 'consistency', 'agreement', 'freshness'] as const;
const DOT = { good: 'ok', warning: 'warn', broken: 'bad', unchecked: 'off' } as const;
const CORRELATION = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const POINTS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });

const stateOf = (check: Check | undefined, isMain: boolean): Check['state'] =>
  isMain ? 'unchecked' : (check?.state ?? 'unchecked');

/** One plain sentence with the real figure for a check (D-022). */
function useSentence(source: SourceId, main: SourceId | null) {
  const { t, i18n } = useTranslation();
  const when = useWhen();
  return (name: Check['check'], check: Check | undefined): string => {
    const mainName = main ? t(`source.${main}`) : '';
    if (name === 'agreement' && source === main) return t('health.unchecked.main');
    if (!check || check.state === 'unchecked') {
      return check?.code === 'tooFewCommon' && main
        ? t('health.unchecked.agreement', { main: mainName })
        : t('health.unchecked.none');
    }
    const query = check.kind ? t(`health.query.${check.kind}`) : '';
    const value = check.correlation === null ? '' : CORRELATION.format(check.correlation);
    const figures = { query, value, main: mainName };
    if (check.code !== null) {
      const key = `health.code.${check.code}`;
      // A code this version does not know gets a general sentence, never the code itself.
      if (!i18n.exists(key) && !i18n.exists(`${key}_other`)) {
        return t(`health.general.${check.state === 'broken' ? 'broken' : 'warning'}`, figures);
      }
      const { rows, min, calibration, patch, current } = check.data;
      return t(key as 'health.code.oldPatch', {
        ...figures,
        min,
        patch,
        current,
        calibration: typeof calibration === 'number' ? POINTS.format(calibration) : '',
        count: Number(rows ?? 0),
        rows,
      });
    }
    if (check.state !== 'good')
      return t(`health.general.${check.state === 'broken' ? 'broken' : 'warning'}`, figures);
    return t(`health.good.${name}`, { ...figures, count: check.kinds, when: when(check.checkedAt) ?? '' });
  };
}

/** How many of the last 30 days had a problem, and when the last one was. */
function ProblemDays({ history }: { history: NonNullable<Detail>['history'] }) {
  const { t } = useTranslation();
  const bad = history.map((day) => day !== null && day !== 'ok');
  const count = bad.filter(Boolean).length;
  if (count === 0) return <p className="hd-days">{t('health.days.none')}</p>;
  const ago = history.length - 1 - bad.lastIndexOf(true);
  const last =
    ago === 0
      ? t('health.days.today')
      : ago === 1
        ? t('health.days.yesterday')
        : t('health.days.ago', { count: ago });
  return <p className="hd-days">{t('health.days.some', { count, when: last })}</p>;
}

/** The open row of a source in the settings: its four checks and its 30 days (D-022, D-046). */
export function SourceHealthDetail({
  id,
  state,
  source,
  main,
}: {
  id: string;
  state: AppState;
  source: SourceId;
  /** The source the others are compared with: the first one in use. */
  main: SourceId | null;
}) {
  const { t } = useTranslation();
  const when = useWhen();
  const sentence = useSentence(source, main);
  const detail = state.sourceDetails?.[source];
  const blocked = state.data.sources.find((entry) => entry.source === source)?.status === 'blocked';
  const failure = detail?.failure;

  return (
    <div className="hd" id={id}>
      {blocked && <p className="hd-note bad">{t('health.blocked')}</p>}
      {!blocked && failure && (
        <p className="hd-note">
          {t(i18nFailure(failure.code), {
            query: t(`health.query.${failure.kind}`),
            when: when(failure.checkedAt) ?? '',
          })}
        </p>
      )}
      <ul className="hd-checks">
        {NAMES.map((name) => {
          const check = detail?.checks.find((entry) => entry.check === name);
          // The main source has nothing to agree with, whatever an older check said.
          const status = stateOf(check, name === 'agreement' && source === main);
          return (
            <li key={name} data-check={name} data-state={status}>
              <b>
                <i className={`st-dot ${DOT[status]}`} aria-hidden="true" />
                {t(`health.check.${name}`)}
                <span className="sr-only">{t(`health.state.${status}`)}</span>
              </b>
              <p>{sentence(name, check)}</p>
            </li>
          );
        })}
      </ul>
      {detail && <ProblemDays history={detail.history} />}
    </div>
  );
}

const FAILURES = ['timeout', 'refused', 'requestFailed'] as const;
const i18nFailure = (code: string) => {
  const known = FAILURES.find((entry) => entry === code);
  return `health.failure.${known ?? 'other'}` as const;
};
