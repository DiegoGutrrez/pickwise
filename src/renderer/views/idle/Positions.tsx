/** My five positions, or all of them: picking one changes every block that is about a position (D-114, D-137). */
import { useTranslation } from 'react-i18next';
import type { IdlePositions } from '../../../shared/contract';
import { useIntent } from '../../app/environment';
import { PositionIcon } from '../../components/icons';
import { LineIcon, WinRate } from './bits';

export function Positions({ positions }: { positions: IdlePositions }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { all } = positions;
  return (
    <div className="idle-positions">
      <h2>
        <LineIcon name="user" />
        {t('idle.positions.title')}
      </h2>
      <div className="idle-poscards" role="group" aria-label={t('idle.positions.title')}>
        {positions.rows.map(({ role, games, wins }) => (
          <button
            key={role}
            type="button"
            className="idle-filter idle-poscard"
            aria-pressed={positions.role === role}
            onClick={() => intent('selectIdleRole', { role })}
          >
            {positions.auto === role && <span className="auto">{t('idle.positions.auto')}</span>}
            <PositionIcon role={role} />
            <b>{t(`role.${role}`)}</b>
            <WinRate games={games} wins={wins} />
            <span className="sub">{t('idle.champions.games', { count: games })}</span>
          </button>
        ))}
        <button
          type="button"
          className="idle-filter every"
          aria-pressed={positions.role === 'ALL'}
          onClick={() => intent('selectIdleRole', { role: 'ALL' })}
        >
          <b className="long">{t('idle.positions.all')}</b>
          <b className="short">{t('idle.positions.allShort')}</b>
          <WinRate games={all.games} wins={all.wins} />
          <span className="sub">{t('idle.champions.games', { count: all.games })}</span>
        </button>
      </div>
    </div>
  );
}
