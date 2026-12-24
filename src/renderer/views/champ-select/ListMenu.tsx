import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import { Menu, useToast, type MenuAnchor } from '../../components/overlays';
import type { PersonalListsView } from '../../../shared/contract';

type Membership = 'favorite' | 'penalized' | 'hidden' | null;

export function membershipOf(lists: PersonalListsView, championId: number): Membership {
  if (lists.favorite.includes(championId)) return 'favorite';
  if (lists.penalized.includes(championId)) return 'penalized';
  if (lists.hidden.includes(championId)) return 'hidden';
  return null;
}

/**
 * Right-click on a champion row (D-051): favorite, penalize or hide. The first two are only labels, hiding takes
 * the champion out of the lists (D-086). A champion sits in one list at most; a toast confirms each change with *Undo*.
 */
export function ListMenu({
  championId,
  anchor,
  lists,
  onClose,
}: {
  championId: number;
  anchor: MenuAnchor;
  lists: PersonalListsView;
  onClose: (refocus: boolean) => void;
}) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const toast = useToast();
  const name = game.championName(championId);
  const current = membershipOf(lists, championId);

  const apply = (next: Membership) => intent('setChampionList', { championId, list: next });
  const change = (next: Membership) => {
    apply(next);
    onClose(next !== 'hidden');
    const message =
      next === 'hidden'
        ? t('listMenu.toast.hidden', { name })
        : next === 'favorite'
          ? t('listMenu.toast.favorite', { name })
          : next === 'penalized'
            ? t('listMenu.toast.penalized', { name })
            : current === 'favorite'
              ? t('listMenu.toast.unfavorite', { name })
              : t('listMenu.toast.unpenalized', { name });
    toast(message, () => apply(current));
  };

  return (
    <Menu anchor={anchor} onClose={onClose} className="lmenu" label={t('listMenu.label', { name })}>
      <div className="lm-h">
        <GameIcon src={game.championIcon(championId)} />
        {name}
      </div>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={current === 'favorite'}
        onClick={() => change(current === 'favorite' ? null : 'favorite')}
      >
        <span className="ico k-fav" aria-hidden="true">
          {t('badge.icon.favorite')}
        </span>
        {current === 'favorite' ? t('listMenu.unfavorite') : t('listMenu.favorite')}
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={current === 'penalized'}
        onClick={() => change(current === 'penalized' ? null : 'penalized')}
      >
        <span className="ico k-pen" aria-hidden="true">
          {t('badge.icon.penalized')}
        </span>
        {current === 'penalized' ? t('listMenu.unpenalize') : t('listMenu.penalize')}
      </button>
      <div className="sepline" />
      <button type="button" role="menuitem" onClick={() => change('hidden')}>
        <span className="ico" aria-hidden="true">
          {t('listMenu.hideIcon')}
        </span>
        {t('listMenu.hide')}
      </button>
      <small>{t('listMenu.alsoInSettings')}</small>
    </Menu>
  );
}
