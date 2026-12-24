import { useTranslation } from 'react-i18next';
import { formatRate, tone } from '../lib/format';
import { BADGE_ORDER, type BadgeKind } from '../../shared/contract';

/** A win rate with a smaller % sign, green from 50% and red below (D-039). */
export function WinRate({ value, className = 'wr' }: { value: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={`${className} ${tone(value)}`}>
      {formatRate(value)}
      <small>{t('format.percentSign')}</small>
    </span>
  );
}

/** Badges as coloured words or icons; the style comes from the window's `data-badges` (D-039). */
export function Badges({ badges }: { badges: BadgeKind[] }) {
  const { t } = useTranslation();
  if (badges.length === 0) return null;
  const sorted = BADGE_ORDER.filter((kind) => badges.includes(kind));
  return (
    <span className="badges">
      {sorted.map((kind) => (
        <span key={kind} className="badge" data-k={kind} title={t(`badge.title.${kind}`)}>
          <span className="bt">{t(`badge.label.${kind}`)}</span>
        </span>
      ))}
    </span>
  );
}

/** Loading rows shaped like the lists: the large ones first, as many as in the list (D-048, D-130). */
export function SkeletonRows({ count, pair = false }: { count: number; pair?: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={`sk-row ${index < (pair ? 3 : 5) ? 'big' : 'dim'}${pair ? ' pair' : ''}`}
          aria-hidden="true"
        >
          <i className="sk c" />
          <span>
            <i className="sk l1" />
            <i className="sk l2" />
          </span>
          <i className="sk n" />
        </div>
      ))}
    </>
  );
}
