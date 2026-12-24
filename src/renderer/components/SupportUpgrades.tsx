/* The support quest upgrades a champion's players take, the most taken first, and what each is for (D-132). */
import { useTranslation } from 'react-i18next';
import type { SupportUpgradeView } from '../../shared/contract';
import { useGameData } from '../app/environment';
import { formatShare } from '../lib/format';
import { GameIcon } from './icons';

export function SupportUpgrades({ upgrades }: { upgrades: SupportUpgradeView[] }) {
  const { t } = useTranslation();
  const data = useGameData();
  return (
    <div className="sus">
      {upgrades.map(({ itemId, aim, share, state }) => (
        <div key={itemId} className={`su ${state}`}>
          <GameIcon src={data.itemIcon(itemId)} />
          <span>
            <span className="su-n">
              {data.itemName(itemId)}
              {state !== 'later' && <b>{t(`supportItem.state.${state}`)}</b>}
              {share !== null && (
                <span title={t('supportItem.shareTip')}>
                  {t('supportItem.share', { share: formatShare(share) })}
                </span>
              )}
            </span>
            <span className="su-t">
              <b>{t(`supportItem.aim.${aim}`)}</b> {t(`supportItem.effect.${aim}`)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
