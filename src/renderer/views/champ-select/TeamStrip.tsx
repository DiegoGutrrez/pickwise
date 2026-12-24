import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { GameIcon, PinIcon, PositionIcon } from '../../components/icons';
import { anchorBelow, Menu, type MenuAnchor } from '../../components/overlays';
import { LANE_ORDER, type TeamSlotView } from '../../../shared/contract';

function slotClass(slot: TeamSlotView): string {
  const classes = ['slot'];
  if (slot.hovering) classes.push('is-hover');
  if (slot.isPartner) classes.push('is-partner');
  if (slot.isMe) classes.push('is-me', 'has-pick');
  return classes.join(' ');
}

/**
 * Five slots in lane order (D-040). Enemies show their guessed role, and the role chip opens a selector
 * whose choice overrides the guess (pin); main swaps two enemies when the role is taken (D-025).
 */
export function TeamStrip({ slots, side }: { slots: TeamSlotView[]; side: 'enemy' | 'ally' }) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const [menu, setMenu] = useState<{ slot: TeamSlotView; anchor: MenuAnchor; button: HTMLElement } | null>(
    null,
  );

  const close = useCallback(
    (refocus: boolean) => {
      if (refocus) menu?.button.focus();
      setMenu(null);
    },
    [menu],
  );

  return (
    <div className="slots">
      {LANE_ORDER.map((role) => {
        const slot = slots.find((s) => s.role === role);
        const roleName = t(`role.${role}`);
        if (slot?.isMe && slot.championId === null) {
          return (
            <div key={role} className="slot is-me">
              <span className="ph" />
              <span className="pos-wrap" title={roleName} aria-label={roleName}>
                <PositionIcon role={role} />
              </span>
              <span className="st">{t('champSelect.you')}</span>
            </div>
          );
        }
        if (!slot || slot.championId === null) {
          const label = t('champSelect.notPicked', { role: roleName });
          return (
            <div key={role} className="slot is-empty">
              <span className="ph" />
              <span className="pos-wrap" title={label} aria-label={label}>
                <PositionIcon role={role} />
              </span>
            </div>
          );
        }
        const name = game.championName(slot.championId);
        const how =
          slot.roleSource === 'manual'
            ? t('champSelect.roleManual', { role: roleName })
            : side === 'enemy'
              ? t('champSelect.roleGuessed', { role: roleName })
              : roleName;
        return (
          <div key={role} className={slotClass(slot)}>
            <GameIcon
              src={game.championIcon(slot.championId)}
              alt={name}
              title={slot.isPartner ? t('champSelect.yourDuo', { name, role: t(`roleNoun.${role}`) }) : name}
            />
            {side === 'enemy' && slot.cellId !== null ? (
              <button
                type="button"
                className="role"
                aria-haspopup="menu"
                aria-expanded={menu?.slot.cellId === slot.cellId}
                aria-label={t('champSelect.changeRole', { name, how })}
                title={t('champSelect.changeRoleTitle', { how })}
                onClick={(event) => {
                  const button = event.currentTarget;
                  setMenu((current) =>
                    current?.slot.cellId === slot.cellId
                      ? null
                      : { slot, anchor: anchorBelow(button), button },
                  );
                }}
              >
                <PositionIcon role={role} />
                {slot.roleSource === 'manual' && <PinIcon />}
              </button>
            ) : (
              <span className="pos-wrap" title={how} aria-label={how}>
                <PositionIcon role={role} />
              </span>
            )}
            {slot.hovering && <span className="st">{t('champSelect.hovering')}</span>}
            {slot.isMe && !slot.hovering && <span className="st">{t('champSelect.you')}</span>}
          </div>
        );
      })}
      {menu && menu.slot.championId !== null && (
        <Menu
          anchor={menu.anchor}
          onClose={close}
          owner={menu.button}
          label={t('champSelect.plays', { name: game.championName(menu.slot.championId) })}
        >
          <p>{t('champSelect.plays', { name: game.championName(menu.slot.championId) })}</p>
          {LANE_ORDER.map((role) => (
            <button
              key={role}
              type="button"
              role="menuitemradio"
              aria-checked={menu.slot.role === role}
              onClick={() => {
                if (menu.slot.cellId !== null) intent('setEnemyRole', { cellId: menu.slot.cellId, role });
                close(true);
              }}
            >
              <PositionIcon role={role} />
              {t(`role.${role}`)}
            </button>
          ))}
          {menu.slot.roleSource === 'manual' && (
            <>
              <div className="sepline" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (menu.slot.cellId !== null)
                    intent('setEnemyRole', { cellId: menu.slot.cellId, role: null });
                  close(true);
                }}
              >
                {t('champSelect.backToGuess')}
              </button>
            </>
          )}
        </Menu>
      )}
    </div>
  );
}
