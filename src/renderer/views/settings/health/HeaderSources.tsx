import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppState } from '../../../../shared/contract';
import { useWhen } from './when';
import './health.css';

const DOT = { ok: 'ok', warning: 'warn', broken: 'bad', blocked: 'bad' } as const;
/** The word of a source: its health, or that it is switched off. */
const wordOf = ({ enabled, status }: AppState['data']['sources'][number]) =>
  enabled ? (status ?? 'checking') : 'off';
const GAMES = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/**
 * The source names of the header. On hover or keyboard focus, one line per source with its health, games
 * and age. No refresh button: that is only in the idle view (D-092).
 */
export function HeaderSources({
  names,
  age: dataAge,
  sources,
}: {
  names: string;
  /** The age of the data, under the names. */
  age: ReactNode;
  sources: AppState['data']['sources'];
}) {
  const { t } = useTranslation();
  const when = useWhen();
  const id = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = hovered || focused;

  return (
    <span className="hp" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button
        type="button"
        className="hp-names src"
        aria-describedby={id}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          setFocused(false);
          setHovered(false);
        }}
      >
        <span className="src-names">{names}</span>
        {dataAge}
      </button>
      <span className="hp-pop" role="tooltip" id={id} hidden={!open}>
        {sources.map((source) => {
          const age = when(source.lastSuccessAt);
          const word = wordOf(source);
          return (
            <span key={source.source} className="hp-row" data-source={source.source}>
              <i
                className={`st-dot ${source.enabled && source.status ? DOT[source.status] : 'off'}`}
                aria-hidden="true"
              />
              <b>{t(`source.${source.source}`)}</b>
              <span>{t(word === 'off' ? 'health.off' : `settings.sources.health.${word}`)}</span>
              <span className="hp-num">
                {source.games === null
                  ? t('settings.sources.noGames')
                  : t('health.games', { games: GAMES.format(source.games) })}
              </span>
              <span className="hp-num">{age ?? t('settings.sources.noSuccess')}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
