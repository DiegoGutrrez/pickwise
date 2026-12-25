import { useTranslation } from 'react-i18next';
import { useGameData } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import type { BanView } from '../../../shared/contract';

const BANS_PER_TEAM = 5;

/**
 * A team's bans, level with its picks (D-140): grey and struck through, except the ones played in my
 * position, which keep their colour because my lists miss them. Bans to come are empty circles.
 */
export function TeamBans({ bans, side }: { bans: BanView[]; side: 'enemy' | 'ally' }) {
  const { t } = useTranslation();
  const game = useGameData();
  const pending = Math.max(0, BANS_PER_TEAM - bans.length);
  return (
    <div className="bans" role="group" aria-label={t(`champSelect.bans.${side}`)}>
      {bans.map(({ championId, inMyRole }) => {
        const label = t('champSelect.bans.banned', { name: game.championName(championId) });
        return (
          <span key={championId} className={`ban${inMyRole ? ' is-mine' : ''}`} title={label}>
            <GameIcon src={game.championIcon(championId)} alt={label} />
          </span>
        );
      })}
      {Array.from({ length: pending }, (_, i) => (
        <span key={`pending-${i}`} className="ph" />
      ))}
    </div>
  );
}
