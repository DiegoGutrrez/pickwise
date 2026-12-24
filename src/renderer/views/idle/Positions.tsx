/** My five positions beside my rank: picking one changes every block that is about a position (D-114). */
import { useTranslation } from 'react-i18next';
import type { IdlePositions } from '../../../shared/contract';
import { useIntent } from '../../app/environment';
import { PositionIcon } from '../../components/icons';
import { formatRate, tone } from '../../lib/format';
import { LineIcon } from './bits';

export function Positions({ positions }: { positions: IdlePositions }) {
  const { t } = useTranslation();
  const intent = useIntent();
  return (
    <div className="idle-positions">
      <h2>
        <LineIcon name="user" />
        {t('idle.positions.title')}
      </h2>
      <div className="idle-poscards" role="group" aria-label={t('idle.positions.title')}>
        {positions.rows.map(({ role, games, wins }) => {
          const rate = games > 0 ? (100 * wins) / games : null;
          return (
            <button
              key={role}
              type="button"
              className="idle-poscard"
              aria-pressed={positions.role === role}
              onClick={() => intent('selectIdleRole', { role })}
            >
              {positions.auto === role && <span className="auto">{t('idle.positions.auto')}</span>}
              <PositionIcon role={role} />
              <b>{t(`role.${role}`)}</b>
              {rate === null ? (
                <span className="wr none">{t('idle.recent.noLp')}</span>
              ) : (
                <span className={`wr ${tone(rate)}`}>
                  {formatRate(rate)}
                  <small>{t('format.percentSign')}</small>
                </span>
              )}
              <span className="games">{t('idle.champions.games', { count: games })}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
