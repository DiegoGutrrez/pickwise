/** My game modes, as cards like the positions beside them: picking one filters my games in the whole view (D-137). */
import { useTranslation } from 'react-i18next';
import type { IdleModes } from '../../../shared/contract';
import { useEnv, useIntent } from '../../app/environment';
import { LineIcon, WinRate } from './bits';
import { divisionName } from './text';

export function Modes({ modes }: { modes: IdleModes }) {
  const { t } = useTranslation();
  const { assets } = useEnv();
  const intent = useIntent();
  return (
    <div>
      <h2>
        <LineIcon name="modes" />
        {t('idle.modes.title')}
      </h2>
      <div className="idle-modes" role="group" aria-label={t('idle.modes.title')}>
        {modes.rows.map(({ mode, games, wins, rank }) => (
          <button
            key={mode}
            type="button"
            className={`idle-filter${mode === 'all' ? ' every' : ''}`}
            aria-pressed={modes.mode === mode}
            onClick={() => intent('selectIdleMode', { mode })}
          >
            <b>{t(`idle.modes.${mode}`)}</b>
            <WinRate games={games} wins={wins} />
            <span className="sub">
              {rank ? (
                <>
                  {rank.tier !== 'UNRANKED' && <img src={assets.rankCrest(rank.tier)} alt="" />}
                  {divisionName(t, rank.tier, rank.division)}
                </>
              ) : (
                t('idle.champions.games', { count: games })
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
