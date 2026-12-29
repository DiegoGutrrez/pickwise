import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData } from '../../app/environment';
import { Badges, WinRate } from '../../components/data';
import { GameIcon } from '../../components/icons';
import { formatCount, formatSigned } from '../../lib/format';
import type {
  AppState,
  ChampionSheetView,
  ChampSelectView,
  SheetPairView,
  SheetRowView,
} from '../../../shared/contract';

/** Under this many points, an advantage says nothing and stays grey. */
const ADVANTAGE_SHOWN = 1;

function advantageTone(points: number | null): string {
  if (points === null || Math.abs(points) < ADVANTAGE_SHOWN) return '';
  return points > 0 ? 'up' : 'down';
}

/** A click here keeps the sheet open: the sheet itself, a row (it changes the champion) and menus. */
const KEEPS_OPEN = '.csheet, .row, [role="menu"]';

/**
 * The panel that rises from the bottom when a champion is clicked in a list (D-163): how it does against each
 * enemy and with each ally, and its best and worst, in one view. *Esc*, the × or a click elsewhere close it.
 */
export function ChampionSheet({
  sheet,
  state,
  view,
  onClose,
}: {
  sheet: ChampionSheetView;
  state: AppState;
  view: ChampSelectView;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const game = useGameData();
  const name = game.championName(sheet.championId);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest(KEEPS_OPEN)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [onClose]);

  return (
    <>
      <div className="csheet-dim" aria-hidden="true" />
      <section className="csheet" role="dialog" aria-label={t('sheet.label', { name })}>
        <header className="cs-head">
          <GameIcon src={game.championIcon(sheet.championId)} />
          <div>
            <h2>{name}</h2>
            <div className="cs-meta">
              <Badges badges={sheet.badges} />
              <span>{t(`role.${view.myRole}`)}</span>
            </div>
          </div>
          {sheet.standing && (
            <>
              <p className="cs-stat">
                <WinRate value={sheet.standing.winRate} className="cs-big" />
                <span>{t('sheet.winRate', { tier: t(`tier.${state.filters.tier}`) })}</span>
              </p>
              <p className="cs-stat">
                <b className="cs-big">{t('sheet.position', { position: sheet.standing.position })}</b>
                <span>{t('sheet.of', { of: sheet.standing.of, roles: t(`rolePlural.${view.myRole}`) })}</span>
              </p>
            </>
          )}
          <Build sheet={sheet} />
          <button type="button" className="cs-x" aria-label={t('sheet.close')} onClick={onClose}>
            <Icon d={CLOSE} />
          </button>
        </header>

        <div className="cs-body scroll-thin">
          <Team title={t('sheet.against')} pairs={sheet.enemies} mine={view.myRole} mineKey="sheet.lane" />
          <Team title={t('sheet.with')} pairs={sheet.allies} mine={view.duoRole} mineKey="sheet.duo" />
          <section>
            <List good title={t('sheet.goodInto')} rows={sheet.matchups?.goodInto} />
            <List title={t('sheet.strugglesInto')} rows={sheet.matchups?.strugglesInto} />
          </section>
          <section>
            <List good title={t('sheet.bestWith')} rows={sheet.synergies?.bestWith} />
            <List title={t('sheet.worstWith')} rows={sheet.synergies?.worstWith} />
          </section>
        </div>
      </section>
    </>
  );
}

/** Keystone and runes, spells and core, small: they matter least. */
function Build({ sheet }: { sheet: ChampionSheetView }) {
  const game = useGameData();
  const groups = [
    sheet.runeIds.map((id, i) => ({
      key: `r${id}`,
      src: game.runeIcon(id),
      label: game.runeName(id),
      kind: i === 0 ? 'ks' : 'rune',
    })),
    (sheet.spells ?? []).map((id) => ({
      key: `s${id}`,
      src: game.spellIcon(id),
      label: game.spellName(id),
      kind: 'spell',
    })),
    sheet.core.map((id) => ({
      key: `i${id}`,
      src: game.itemIcon(id),
      label: game.itemName(id),
      kind: 'item',
    })),
  ];
  return (
    <div className="cs-build">
      {groups.map((group, index) => (
        <span key={index}>
          {group.map(({ key, src, label, kind }) => (
            <span key={key} className={`cs-ico ${kind}`} title={label}>
              <GameIcon src={src} alt={label} />
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

/** A team, champion by champion: the win rate against or with each, and how far from expected. */
function Team({
  title,
  pairs,
  mine,
  mineKey,
}: {
  title: string;
  pairs: SheetPairView[];
  /** My lane in their team, my duo's in mine: the row that stands out. */
  mine: SheetPairView['role'];
  mineKey: 'sheet.lane' | 'sheet.duo';
}) {
  const { t } = useTranslation();
  const game = useGameData();
  return (
    <section>
      <h3>{title}</h3>
      {pairs.map((pair) => {
        const role = t(`role.${pair.role}`);
        const name = pair.championId === null ? null : game.championName(pair.championId);
        const points = pair.advantage === null ? null : Math.round(pair.advantage * 10) / 10;
        const tone = advantageTone(points);
        return (
          <div
            key={pair.role}
            className={`cs-pair${pair.role === mine ? ' is-mine' : ''}${pair.lowSample ? ' is-low' : ''}`}
            title={
              pair.winRate === null
                ? undefined
                : t(pair.lowSample ? 'sheet.gamesLow' : 'sheet.games', {
                    count: pair.games,
                    games: formatCount(pair.games),
                  })
            }
          >
            {pair.championId === null ? (
              <span className="cs-ph" />
            ) : (
              <GameIcon src={game.championIcon(pair.championId)} />
            )}
            <span className="cs-who">
              {name ?? t('sheet.notPicked')}
              <small>{pair.role === mine ? t(mineKey, { role }) : role}</small>
            </span>
            {pair.loading ? (
              <i className="sk cs-sk" />
            ) : pair.winRate === null ? (
              <span className="cs-none">{pair.championId === null ? '' : t('sheet.noData')}</span>
            ) : (
              <>
                <WinRate value={pair.winRate} className="cs-wr" />
                <span className={`cs-adv ${tone}`} title={t('sheet.advantage')}>
                  {points === null ? '' : formatSigned(points)}
                </span>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

const CLOSE = 'M6 6l12 12M18 6L6 18';
const CHECK = 'M5 12.5l4.5 4.5L19 7';
const WARNING = 'M12 4l9 16H3zM12 10v4M12 17.2v.1';

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/** A best or worst list, told apart by the colour and icon of its title only. */
function List({ title, rows, good = false }: { title: string; rows?: SheetRowView[]; good?: boolean }) {
  const { t } = useTranslation();
  const game = useGameData();
  return (
    <div className="cs-list">
      <h3 className={good ? 'up' : 'down'}>
        <span className="cs-mark">
          <Icon d={good ? CHECK : WARNING} />
        </span>
        {title}
      </h3>
      <div className="cs-rows">
        {!rows ? (
          Array.from({ length: 4 }, (_, i) => <i key={i} className="sk cs-sk-row" />)
        ) : rows.length === 0 ? (
          <p className="cs-none">{t('sheet.noData')}</p>
        ) : (
          rows.map((row) => (
            <div key={row.championId} className="cs-line">
              <GameIcon src={game.championIcon(row.championId)} />
              <span>{game.championName(row.championId)}</span>
              <WinRate value={row.winRate} className="cs-wr" />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
