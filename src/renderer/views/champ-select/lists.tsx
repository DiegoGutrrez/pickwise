import { useTranslation } from 'react-i18next';
import { useGameData } from '../../app/environment';
import { Badges, WinRate } from '../../components/data';
import { GameIcon } from '../../components/icons';
import { useTip } from '../../components/overlays';
import { formatCount, formatRate, formatSigned } from '../../lib/format';
import type { BestRowView, ChampSelectView, CounterSort, ListRowView } from '../../../shared/contract';

export type ListKind = 'counters' | 'duos' | 'blind';

export interface RowContext {
  /** The enemy laner (counters) or my duo (duos), for the breakdown. */
  enemyId: number | null;
  duoId: number | null;
  role: ChampSelectView['myRole'];
  /** Filters, for the blind breakdown: *Diamond+ Global*. */
  filterLabel: string;
  selectedId: number | null;
  onSelect: (championId: number) => void;
  onListMenu: (championId: number, element: HTMLElement, point: { x: number; y: number }) => void;
}

/** Below this many games a row is faded and says *low sample* (D-020; the threshold is main's). */
const isLow = (row: { badges: string[] }) => row.badges.includes('lowSample');

function useRowEvents(ctx: RowContext, championId: number, tipContent: () => React.ReactNode) {
  const tip = useTip();
  return {
    'aria-pressed': ctx.selectedId === championId,
    onClick: () => {
      tip.hide();
      ctx.onSelect(championId);
    },
    onMouseEnter: (event: React.MouseEvent<HTMLElement>) => tip.show(event.currentTarget, tipContent()),
    onMouseLeave: () => tip.hide(),
    onFocus: (event: React.FocusEvent<HTMLElement>) => tip.show(event.currentTarget, tipContent()),
    onBlur: () => tip.hide(),
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      tip.hide();
      ctx.onListMenu(championId, event.currentTarget, { x: event.clientX, y: event.clientY });
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        tip.hide();
        ctx.onListMenu(championId, event.currentTarget, { x: rect.left + 40, y: rect.bottom });
      }
    },
  };
}

/** A row of the counters, duos or blind list. */
export function ListRow({
  kind,
  row,
  sort,
  ctx,
}: {
  kind: ListKind;
  row: ListRowView;
  sort: CounterSort;
  ctx: RowContext;
}) {
  const { t } = useTranslation();
  const game = useGameData();
  const name = game.championName(row.championId);
  const delta = row.winRate - row.baseWinRate;

  const tipContent = () => {
    if (kind === 'blind') {
      return (
        <>
          <b>{name}</b> {t('tip.blind', { wr: formatRate(row.winRate), role: t(`roleNoun.${ctx.role}`) })}
          <br />
          <span className="tsrc">
            {t('tip.blindSource', { filters: ctx.filterLabel, games: formatCount(row.games) })}
          </span>
        </>
      );
    }
    const other = kind === 'counters' ? ctx.enemyId : ctx.duoId;
    const otherName = other === null ? '' : game.championName(other);
    return (
      <>
        <b>{name}</b>{' '}
        {t(kind === 'counters' ? 'tip.vs' : 'tip.with', { wr: formatRate(row.winRate), name: otherName })}
        <br />
        {t(kind === 'counters' ? 'tip.fromMatchup' : 'tip.fromDuo', {
          base: formatRate(row.baseWinRate),
          delta: formatSigned(delta),
        })}
        <br />
        <span className="tsrc">
          {row.perSource
            .map((entry, index) =>
              t(index === 0 ? 'tip.sourceGamesFirst' : 'tip.sourceGames', {
                source: t(`source.${entry.source}`),
                games: formatCount(entry.games),
              }),
            )
            .join(t('tip.sourceSeparator'))}
        </span>
        {isLow(row) && (
          <>
            <br />
            <span className="twarn">{t('tip.lowSample')}</span>
          </>
        )}
      </>
    );
  };
  const events = useRowEvents(ctx, row.championId, tipContent);

  let num: React.ReactNode;
  if (kind === 'counters' && sort === 'realCounter') {
    num = (
      <span className="num">
        <span className={`wr ${delta >= 0 ? 'up' : 'down'}`}>{formatSigned(delta)}</span>
        <span className="sub">{t('list.winRateSub', { wr: formatRate(row.winRate) })}</span>
      </span>
    );
  } else {
    num = (
      <span className="num">
        <WinRate value={row.winRate} />
      </span>
    );
  }

  return (
    <button type="button" className={`row${isLow(row) ? ' is-low' : ''}`} {...events}>
      <GameIcon src={game.championIcon(row.championId)} />
      <span className="who">
        <span className="name">{name}</span>
        <span className="meta">
          <Badges badges={row.badges} />
          <span className="tnum">{t('list.games', { count: row.games, games: formatCount(row.games) })}</span>
        </span>
      </span>
      {num}
    </button>
  );
}

/** A row of best picks: both win rates and the combined score. */
export function BestRow({ row, ctx }: { row: BestRowView; ctx: RowContext }) {
  const { t } = useTranslation();
  const game = useGameData();
  const name = game.championName(row.championId);
  const tipContent = () => (
    <>
      <b>{name}</b> {t('tip.scores', { score: formatSigned(row.score) })}
      <br />
      {t('tip.scoreParts', {
        vs: formatSigned(row.counterWinRate - 50),
        with: formatSigned(row.duoWinRate - 50),
        enemy: ctx.enemyId === null ? '' : game.championName(ctx.enemyId),
        duo: ctx.duoId === null ? '' : game.championName(ctx.duoId),
      })}
    </>
  );
  const events = useRowEvents(ctx, row.championId, tipContent);
  return (
    <button type="button" className="row" {...events}>
      <GameIcon src={game.championIcon(row.championId)} />
      <span className="who">
        <span className="name">{name}</span>
        <span className="meta">
          <Badges badges={row.badges} />
        </span>
      </span>
      <span className="num">
        <span className="pair">
          <WinRate value={row.counterWinRate} />
          <WinRate value={row.duoWinRate} />
        </span>
        <span className="score">{t('list.score', { score: formatSigned(row.score) })}</span>
      </span>
    </button>
  );
}
