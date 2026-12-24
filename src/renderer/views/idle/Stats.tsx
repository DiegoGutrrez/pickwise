/** My last games in the position shown, against my own earlier ones when there are enough. */
import { useTranslation } from 'react-i18next';
import type { IdlePositions, IdleStatKey, IdleStats } from '../../../shared/contract';
import { useEnv, type StatIconName } from '../../app/environment';
import { PositionIcon } from '../../components/icons';
import { LineIcon } from './bits';

interface Shape {
  icon: StatIconName;
  decimals: number;
  percent?: true;
  lowerIsBetter?: true;
}

const SHAPES: Record<IdleStatKey, Shape> = {
  visionPerMin: { icon: 'vision', decimals: 2 },
  controlWards: { icon: 'control', decimals: 1 },
  killParticipation: { icon: 'kp', decimals: 0, percent: true },
  deaths: { icon: 'deaths', decimals: 1, lowerIsBetter: true },
  wardsCleared: { icon: 'cleared', decimals: 1 },
  csPerMin: { icon: 'cs', decimals: 1 },
  damageShare: { icon: 'damage', decimals: 0, percent: true },
  goldPerMin: { icon: 'gold', decimals: 0 },
  dragonShare: { icon: 'dragon', decimals: 0, percent: true },
  grubHeraldShare: { icon: 'herald', decimals: 0, percent: true },
  turretDamage: { icon: 'turret', decimals: 0 },
};

export function Stats({ stats, role }: { stats: IdleStats | null; role: IdlePositions['role'] }) {
  const { t } = useTranslation();
  const games = stats && t('idle.stats.games', { count: stats.games });
  const position = t(`role.${role}`).toLowerCase();
  return (
    <div className="idle-blk">
      <div className="idle-hrow">
        <h2>
          <PositionIcon role={role} />
          {t('idle.stats.title', { role: position })}
        </h2>
        {stats && (
          <span className="idle-sum">
            {stats.earlierGames === null
              ? t('idle.stats.uncompared', { games })
              : t('idle.stats.compared', { games, count: stats.earlierGames })}
          </span>
        )}
      </div>
      {stats ? (
        <div className="idle-stats">
          {stats.stats.map((stat) => (
            <Stat key={stat.key} stat={stat} />
          ))}
        </div>
      ) : (
        <p className="idle-empty">{t('idle.stats.emptyRole', { role: position })}</p>
      )}
    </div>
  );
}

function Stat({ stat }: { stat: IdleStats['stats'][number] }) {
  const { t, i18n } = useTranslation();
  const { assets } = useEnv();
  const { icon, decimals, percent, lowerIsBetter } = SHAPES[stat.key];
  const format = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const show = (value: number) => `${format.format(value)}${percent ? t('format.percentSign') : ''}`;
  const round = (value: number) => Number(value.toFixed(decimals));
  const change = stat.previous === null ? null : round(stat.value) - round(stat.previous);
  const better = change !== null && (lowerIsBetter ? change < 0 : change > 0);
  return (
    <div className="idle-stat">
      <span className="ico">
        {icon === 'cs' ? (
          // The client's minion icon is a sprite of two, one above the other.
          <span className="cs" style={{ backgroundImage: `url("${assets.statIcon(icon)}")` }} />
        ) : (
          <img src={assets.statIcon(icon)} alt="" />
        )}
      </span>
      <span className="v">{show(stat.value)}</span>
      <span className="k">{t(`idle.stats.${stat.key}`)}</span>
      {change !== null &&
        stat.previous !== null &&
        (round(change) === 0 ? (
          <span className="c">{t('idle.stats.same', { previous: show(stat.previous) })}</span>
        ) : (
          <span className={`c ${better ? 'up' : 'down'}`}>
            <LineIcon name={change > 0 ? 'up' : 'arrowDown'} className="idle-arrow" />
            {t(better ? 'idle.stats.better' : 'idle.stats.worse', {
              amount: show(Math.abs(change)),
              previous: show(stat.previous),
            })}
          </span>
        ))}
    </div>
  );
}
