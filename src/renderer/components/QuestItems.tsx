/*
 * The role quest items a champion's players take, the most taken first, and what each is for: the support
 * upgrades (D-132) and the jungle companions (D-151). What each does is on hover (D-156).
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { JungleCompanionView, SupportUpgradeView } from '../../shared/contract';
import { useGameData } from '../app/environment';
import { formatShare } from '../lib/format';
import { GameIcon } from './icons';

export function SupportUpgrades({ upgrades }: { upgrades: SupportUpgradeView[] }) {
  const { t } = useTranslation();
  return (
    <div className="sus">
      {upgrades.map(({ itemId, aim, share, state }) => (
        <Option
          key={itemId}
          itemId={itemId}
          share={share}
          shareTip={t('supportItem.shareTip')}
          state={state === 'later' ? null : t(`supportItem.state.${state}`)}
          aim={t(`supportItem.aim.${aim}`)}
          effect={t(`supportItem.effect.${aim}`)}
        />
      ))}
    </div>
  );
}

export function JungleCompanions({ companions }: { companions: JungleCompanionView[] }) {
  const { t } = useTranslation();
  return (
    <div className="sus">
      {companions.map(({ itemId, aim, share }) => (
        <Option
          key={itemId}
          itemId={itemId}
          share={share}
          shareTip={t('companion.shareTip')}
          state={null}
          aim={t(`companion.aim.${aim}`)}
          effect={t(`companion.effect.${aim}`)}
        />
      ))}
    </div>
  );
}

function Option({
  itemId,
  share,
  shareTip,
  state,
  aim,
  effect,
}: {
  itemId: number;
  share: number | null;
  shareTip: string;
  state: ReactNode;
  aim: string;
  effect: string;
}) {
  const { t } = useTranslation();
  const data = useGameData();
  return (
    <div className={`su ${state === null ? 'later' : 'next'}`} title={effect}>
      <GameIcon src={data.itemIcon(itemId)} />
      <span>
        <span className="su-n">
          {data.itemName(itemId)}
          {state !== null && <b>{state}</b>}
          {share !== null && (
            <span title={shareTip}>{t('supportItem.share', { share: formatShare(share) })}</span>
          )}
        </span>
        <span className="su-t">{aim}</span>
      </span>
    </div>
  );
}
