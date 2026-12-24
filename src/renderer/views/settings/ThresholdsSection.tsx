import { useTranslation } from 'react-i18next';
import { useGameData } from '../../app/environment';
import type { AppState } from '../../../shared/contract';
import { usePending } from './usePending';

/** Must match `defaultSettings().thresholds` (the renderer cannot import the core; a test checks it). */
export const DEFAULT_THRESHOLDS = { hotBaseWr: 52, counterDelta: 2, minSharePct: 0.5 } as const;

type Key = keyof typeof DEFAULT_THRESHOLDS;

const STEPPERS = {
  hotBaseWr: { min: 50, max: 56, step: 0.5 },
  counterDelta: { min: 0.5, max: 5, step: 0.5 },
  minSharePct: { min: 0, max: 5, step: 0.1 },
} as const;

export function ThresholdsSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const game = useGameData();
  const [values, send] = usePending(state.settings.thresholds);
  const counts = state.thresholdCounts;
  const changed = (Object.keys(DEFAULT_THRESHOLDS) as Key[]).some(
    (key) => values[key] !== DEFAULT_THRESHOLDS[key],
  );

  const rows = [
    {
      key: 'hotBaseWr' as const,
      title: t('settings.thresholds.hot.title'),
      desc: t('settings.thresholds.hot.desc'),
      word: { tone: 'hot', text: t('badge.label.hot') },
      value: values.hotBaseWr.toFixed(1),
      unit: t('settings.thresholds.hot.unit'),
      effect:
        counts?.hotSupports === undefined
          ? null
          : t('settings.thresholds.hot.effect', { count: counts.hotSupports }),
    },
    {
      key: 'counterDelta' as const,
      title: t('settings.thresholds.real.title'),
      desc: t('settings.thresholds.real.desc'),
      word: { tone: 'real', text: t('badge.label.realCounter') },
      value: t('settings.thresholds.plus', { value: values.counterDelta.toFixed(1) }),
      unit: t('settings.thresholds.real.unit'),
      effect: counts?.realCounters
        ? t('settings.thresholds.real.effect', {
            count: counts.realCounters.count,
            name: game.championName(counts.realCounters.vsChampionId),
          })
        : null,
    },
    {
      key: 'minSharePct' as const,
      title: t('settings.thresholds.share.title'),
      desc: t('settings.thresholds.share.desc'),
      word: null,
      value: values.minSharePct.toFixed(1),
      unit: t('settings.thresholds.share.unit'),
      effect:
        counts?.underMinShare === undefined
          ? null
          : t('settings.thresholds.share.effect', { count: counts.underMinShare }),
    },
  ];

  const step = (key: Key, direction: -1 | 1) => {
    const { min, max, step: size } = STEPPERS[key];
    const next = Math.round((values[key] + direction * size) * 100) / 100;
    const clamped = Math.min(max, Math.max(min, next));
    // A value already past the range (set by hand) is left alone rather than jumped back.
    if ((clamped - values[key]) * direction > 0) {
      send({ ...values, [key]: clamped }, { thresholds: { [key]: clamped } });
    }
  };

  return (
    <>
      <p className="st-lead">{t('settings.thresholds.lead')}</p>
      {rows.map((row) => (
        <div key={row.key} className="st-thr" data-threshold={row.key}>
          <div>
            <b>
              {row.title}
              {row.word && <span className={`st-word ${row.word.tone}`}>{row.word.text}</span>}
            </b>
            <small>{row.desc}</small>
          </div>
          <span className="st-step" role="group" aria-label={row.title}>
            <button
              type="button"
              aria-label={t('settings.thresholds.lower', { name: row.title })}
              onClick={() => step(row.key, -1)}
            >
              {'−'}
            </button>
            <output aria-live="polite">
              {row.value}
              <small>{row.unit}</small>
            </output>
            <button
              type="button"
              aria-label={t('settings.thresholds.raise', { name: row.title })}
              onClick={() => step(row.key, 1)}
            >
              {'+'}
            </button>
          </span>
          <span className="st-effect">{row.effect}</span>
        </div>
      ))}
      <div className="st-thr-foot">
        <button
          type="button"
          className="btn"
          disabled={!changed}
          onClick={() => send({ ...DEFAULT_THRESHOLDS }, { thresholds: { ...DEFAULT_THRESHOLDS } })}
        >
          {t('settings.thresholds.reset')}
        </button>
        <span>{t('settings.thresholds.defaults')}</span>
      </div>
    </>
  );
}
