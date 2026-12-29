import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { SkeletonRows } from '../../components/data';
import { GameIcon, PositionIcon } from '../../components/icons';
import type { MenuAnchor } from '../../components/overlays';
import type { ChampSelectView as ChampSelectVm, AppState } from '../../../shared/contract';
import { ChampionSheet } from './ChampionSheet';
import { ListMenu } from './ListMenu';
import { BestRow, ListRow, type RowContext } from './lists';
import { TeamBans } from './TeamBans';
import { TeamStrip } from './TeamStrip';

const SORT_MODES = ['winRate', 'realCounter'] as const;
const BLIND_SORT_MODES = ['winRate', 'pickRate'] as const;

/**
 * Champ select (D-040): enemy team and the counters | my team and the duos | best picks, read left to
 * right. With no enemy laner the counters column is the blind list;
 * with no duo pick the duos wait; best picks says what it is waiting for (D-045).
 */
export function ChampSelectView({ state, view }: { state: AppState; view: ChampSelectVm }) {
  const { t } = useTranslation();
  const game = useGameData();
  const intent = useIntent();
  const rows = state.settings.display.rowsPerList;
  const [menu, setMenu] = useState<{ championId: number; anchor: MenuAnchor; element: HTMLElement } | null>(
    null,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const enemy = view.enemyLanerId;
  const duo = view.myDuoId;
  const enemyName = enemy === null ? null : game.championName(enemy);
  const duoName = duo === null ? null : game.championName(duo);
  const laneRole = t(`roleNoun.${view.myRole}`);
  const waitingDuo = t('champSelect.waitingDuo', { role: t(`roleNoun.${view.duoRole}`) });

  const closeMenu = useCallback(
    (refocus: boolean) => {
      if (refocus && menu && document.contains(menu.element)) menu.element.focus();
      setMenu(null);
    },
    [menu],
  );

  const ctx: RowContext = {
    enemyId: enemy,
    duoId: duo,
    role: view.myRole,
    filterLabel: t('tip.filterLabel', {
      tier: t(`tier.${state.filters.tier}`),
      region: t(`region.${state.filters.region}`),
    }),
    selectedId: sheetOpen ? (view.focus?.championId ?? null) : null,
    onSelect: (championId) => {
      setSheetOpen(true);
      intent('focusCandidate', { championId });
    },
    onListMenu: (championId, element, point) =>
      setMenu({ championId, element, anchor: { kind: 'point', x: point.x, y: point.y } }),
  };

  const counterList = enemy === null ? view.blind : view.counters;

  return (
    <>
      <main className="board">
        <section className="col" aria-labelledby="h-enemy">
          <div className="top">
            <h2 id="h-enemy">{t('champSelect.enemyTeam')}</h2>
            <TeamStrip slots={view.enemyTeam} side="enemy" />
            {view.bans && <TeamBans bans={view.bans.enemy} side="enemy" />}
          </div>
          <div className="list-h">
            <h3>
              {enemyName
                ? t('champSelect.countersVs', { name: enemyName })
                : t('champSelect.strongest', { roles: t(`rolePlural.${view.myRole}`) })}
            </h3>
            {!enemyName && (
              <span className="seg" role="group" aria-label={t('champSelect.sortBlindBy')}>
                {BLIND_SORT_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={(view.blindSort === 'pickRate' ? 'pickRate' : 'winRate') === mode}
                    onClick={() => intent('setSortMode', { list: 'blind', mode })}
                  >
                    {t(`champSelect.blindSort.${mode}`)}
                  </button>
                ))}
              </span>
            )}
            {enemyName && (
              <span className="seg" role="group" aria-label={t('champSelect.sortBy')}>
                {SORT_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={view.counterSort === mode}
                    onClick={() => intent('setSortMode', { list: 'counters', mode })}
                  >
                    {t(`champSelect.sort.${mode}`)}
                  </button>
                ))}
              </span>
            )}
          </div>
          {!enemyName && <p className="list-note">{t('champSelect.blindNote', { role: laneRole })}</p>}
          <div className="rows scroll-thin">
            {view.loading.counters ? (
              <SkeletonRows count={rows} />
            ) : (
              counterList.map((row) => (
                <ListRow
                  key={row.championId}
                  kind={enemy === null ? 'blind' : 'counters'}
                  row={row}
                  sort={view.counterSort}
                  ctx={ctx}
                />
              ))
            )}
          </div>
        </section>

        <section className="col" aria-labelledby="h-ally">
          <div className="top">
            <h2 id="h-ally">{t('champSelect.yourTeam')}</h2>
            <TeamStrip slots={view.myTeam} side="ally" />
            {view.bans && <TeamBans bans={view.bans.ally} side="ally" />}
          </div>
          <div className="list-h">
            <h3>{duoName ? t('champSelect.duosWith', { name: duoName }) : t('champSelect.duos')}</h3>
            {view.duoOptions.length > 1 && (
              <span className="seg duo-seg" role="group" aria-label={t('champSelect.duoWith')}>
                {view.duoOptions.map((role) => (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={view.duoRole === role}
                    onClick={() =>
                      intent('updateSettings', {
                        duos: { [view.myRole]: role },
                      })
                    }
                  >
                    <PositionIcon role={role} />
                    {t(`role.${role}`)}
                  </button>
                ))}
              </span>
            )}
          </div>
          <div className="rows scroll-thin">
            {duo === null ? (
              <p className="empty">{waitingDuo}</p>
            ) : view.loading.duos ? (
              <SkeletonRows count={rows} />
            ) : (
              view.duos.map((row) => (
                <ListRow key={row.championId} kind="duos" row={row} sort="winRate" ctx={ctx} />
              ))
            )}
          </div>
        </section>

        <section className="col best" aria-labelledby="h-best">
          <div className="top">
            <h2 id="h-best">{t('champSelect.bestPicks')}</h2>
            <div className="pairsum">
              <GameIcon src={enemy === null ? null : game.championIcon(enemy)} alt={enemyName ?? ''} />
              <span className="plus" aria-hidden="true">
                {t('champSelect.plus')}
              </span>
              <GameIcon src={duo === null ? null : game.championIcon(duo)} alt={duoName ?? ''} />
              <p>
                {enemyName && duoName
                  ? t('champSelect.pairSummary', { enemy: enemyName, duo: duoName })
                  : t('champSelect.pairNeeds', {
                      enemy: laneRole,
                      duo: t(`roleNoun.${view.duoRole}`),
                    })}
              </p>
            </div>
          </div>
          <div className="list-h">
            <h3>{enemyName && duoName ? t('champSelect.bestTitle') : ''}</h3>
          </div>
          <div className="rows scroll-thin">
            {!enemyName || !duoName ? (
              <p className="empty">
                {!enemyName ? t('champSelect.waitingEnemy', { role: laneRole }) : waitingDuo}
              </p>
            ) : view.loading.counters || view.loading.duos ? (
              <SkeletonRows count={rows} pair />
            ) : (
              <>
                {view.best.slice(0, rows).map((row) => (
                  <BestRow key={row.championId} row={row} ctx={ctx} />
                ))}
                {view.best.length < rows && (
                  <p className="empty">{t('champSelect.bestFew', { count: view.best.length })}</p>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {sheetOpen && view.sheet && (
        <ChampionSheet sheet={view.sheet} state={state} view={view} onClose={closeSheet} />
      )}

      {menu && (
        <ListMenu championId={menu.championId} anchor={menu.anchor} lists={view.lists} onClose={closeMenu} />
      )}
    </>
  );
}
