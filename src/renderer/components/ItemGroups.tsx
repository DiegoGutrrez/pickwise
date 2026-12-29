/* The situational items of a champion, one block per use (D-128). With `onPick`, each item is a button. */
import { useTranslation } from 'react-i18next';
import type { ItemGroupView } from '../../shared/contract';
import { useGameData } from '../app/environment';
import { formatCount, formatSigned } from '../lib/format';
import { GameIcon } from './icons';
import { useTip } from './overlays';

const OWNED_MARK = '✓';

type Entry = ItemGroupView['items'][number];

export function ItemGroups({
  groups,
  onPick,
}: {
  groups: ItemGroupView[];
  onPick?: (itemId: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="ugs">
      {groups.map(({ use, items }) => (
        <div key={use} className="ug" role="group" aria-label={t(`itemUse.${use}`)}>
          <span className="ug-l">{t(`itemUse.${use}`)}</span>
          <span className="ug-i">
            {items.map((item) => (
              <GroupItem key={item.itemId} item={item} onPick={onPick} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function GroupItem({ item, onPick }: { item: Entry; onPick: ((itemId: number) => void) | undefined }) {
  const { t } = useTranslation();
  const data = useGameData();
  const tip = useTip();
  const { itemId, cost, impact, games, owned } = item;
  const name = data.itemName(itemId);
  const content = (
    <>
      <b>{name}</b>
      <br />
      {t('itemUse.cost', { gold: formatCount(cost) })}
      {impact !== null && games !== null && (
        <>
          <br />
          {t('itemUse.impact', { impact: formatSigned(impact), games: formatCount(games) })}
        </>
      )}
    </>
  );
  const hover = {
    onMouseEnter: (event: React.SyntheticEvent) => tip.show(event.currentTarget, content),
    onMouseLeave: tip.hide,
    onFocus: (event: React.SyntheticEvent) => tip.show(event.currentTarget, content),
    onBlur: tip.hide,
  };
  const className = `ug-it${owned ? ' owned' : ''}`;
  const body = (
    <>
      <GameIcon src={data.itemIcon(itemId)} alt={name} />
      {owned ? (
        <span className="ug-v" role="img" aria-label={t('itemUse.owned')}>
          {OWNED_MARK}
        </span>
      ) : impact === null ? (
        <span className="ug-v muted">{formatCount(cost)}</span>
      ) : (
        <span className={`ug-v ${impact >= 0 ? 'up' : 'down'}`}>
          {t('itemUse.percent', { value: formatSigned(impact) })}
        </span>
      )}
    </>
  );
  return onPick && !owned ? (
    <button type="button" className={className} onClick={() => onPick(itemId)} {...hover}>
      {body}
    </button>
  ) : (
    <span className={className} {...hover}>
      {body}
    </span>
  );
}
