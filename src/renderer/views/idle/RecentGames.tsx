/** My last 20 stored games in the mode and position shown, one row each. */
import { useTranslation } from 'react-i18next';
import type { IdleGame, IdleRecent, IdleView } from '../../../shared/contract';
import { useEnv, useGameData } from '../../app/environment';
import { GameIcon, PositionIcon } from '../../components/icons';
import { formatClock, formatCount, formatRate } from '../../lib/format';
import { ChampionIcon, type IdleScope, RoleIcon, ScopeTitle, useScopeNames } from './bits';
import { signed, when } from './text';

const ITEM_SLOTS = 6;

/** Vision is a score, kill participation a percentage and CS a rate. */
function formatStat(key: IdleRecent['statKey'], value: number | null): string {
  if (value === null) return '–';
  if (key === 'csPerMin') return formatRate(value);
  return key === 'killParticipation' ? `${formatCount(value)}%` : formatCount(value);
}

export function RecentGames({
  recent,
  scope,
  sync,
}: {
  recent: IdleRecent | null;
  scope: IdleScope;
  sync: IdleView['gamesSync'];
}) {
  const { t } = useTranslation();
  const names = useScopeNames(scope);
  return (
    <div className="idle-blk idle-recent">
      <div className="idle-hrow">
        <h2>
          <RoleIcon role={scope.role} />
          {recent ? (
            <ScopeTitle scope={scope} text="idle.recent.title" count={recent.games.length} />
          ) : (
            <ScopeTitle scope={scope} text="idle.recent.titleEmpty" />
          )}
          <span className={`idle-sync ${sync ?? ''}`} role="status">
            {sync && (
              <>
                <i aria-hidden="true" />
                {t(`idle.recent.sync.${sync}`)}
              </>
            )}
          </span>
        </h2>
        {recent && <Summary recent={recent} />}
      </div>
      {recent ? (
        <div className="idle-games scroll-thin" role="list">
          {recent.games.map((game) => (
            <Game key={game.gameId} game={game} statKey={recent.statKey} scope={scope} />
          ))}
        </div>
      ) : (
        <p className="idle-empty">{t('idle.noGames', { scope: names.scope })}</p>
      )}
    </div>
  );
}

function Summary({ recent }: { recent: IdleRecent }) {
  const { t } = useTranslation();
  return (
    <span className="idle-sum">
      <b>
        {t('idle.recent.wins', { count: recent.wins })}, {t('idle.recent.losses', { count: recent.losses })}
      </b>
      {recent.lpChange !== null && (
        <>
          {', '}
          <span className={recent.lpChange >= 0 ? 'up' : 'down'}>
            {t('idle.recent.lp', { lp: signed(recent.lpChange) })}
          </span>
        </>
      )}
      .{' '}
      {t(`idle.recent.average.${recent.statKey}`, {
        kda: formatRate(recent.kda),
        value: formatStat(recent.statKey, recent.stat),
      })}
    </span>
  );
}

function Game({
  game,
  statKey,
  scope,
}: {
  game: IdleGame;
  statKey: IdleRecent['statKey'];
  scope: IdleScope;
}) {
  const { t } = useTranslation();
  const { now } = useEnv();
  const data = useGameData();
  const result = t(game.win ? 'idle.status.victory' : 'idle.status.defeat');
  const champion = data.championName(game.championId);
  const duo = game.role === 'UTILITY' || game.role === 'BOTTOM';
  const ranked = game.mode === 'solo' || game.mode === 'flex';
  const played = when(t, game.playedAt, now());
  const lane = (id: number | null, label: 'partner' | 'opponent') =>
    id === null ? (
      <span className="ph" title={t('idle.recent.unknown')} />
    ) : (
      <ChampionIcon id={id} title={t(`idle.recent.${label}`, { champion: data.championName(id) })} />
    );
  return (
    <div
      className={`idle-game ${game.win ? 'w' : 'l'}`}
      role="listitem"
      aria-label={t('idle.recent.row', { result, champion })}
    >
      <ChampionIcon id={game.championId} />
      <span className="idle-setup">
        <GameIcon
          className="idle-ks"
          src={game.keystoneId === null ? null : data.runeIcon(game.keystoneId)}
          title={game.keystoneId === null ? undefined : data.runeName(game.keystoneId)}
        />
        {game.spells.map((spell, index) => (
          <GameIcon
            key={index}
            className="idle-spell"
            src={data.spellIcon(spell)}
            title={data.spellName(spell)}
          />
        ))}
      </span>
      <span className="idle-cell">
        <span className={`v res ${game.win ? 'up' : 'down'}`}>
          {result}
          {scope.role === 'ALL' && game.role && <PositionIcon role={game.role} />}
        </span>
        <span className="k">
          {scope.mode === 'all'
            ? t('idle.recent.inMode', { mode: t(`idle.modes.${game.mode}`), when: played })
            : t('idle.recent.duration', { duration: formatClock(game.durationS * 1000), when: played })}
        </span>
      </span>
      <span className="idle-lane">
        {(duo || game.partnerId !== null) && lane(game.partnerId, 'partner')}
        {t('idle.recent.vs')}
        {lane(game.opponentId, 'opponent')}
      </span>
      <span className="idle-cell">
        <span className="v">
          {game.kills} / {game.deaths} / {game.assists}
        </span>
        <span className="k">{t('idle.recent.kda', { kda: formatRate(game.kda) })}</span>
      </span>
      <span className="idle-cell vis">
        <span className="v">{formatStat(statKey, game.stat)}</span>
        <span className="k">{t(`idle.recent.stat.${statKey}`)}</span>
      </span>
      <span className="idle-items">
        {Array.from({ length: ITEM_SLOTS }, (_, slot) => {
          const item = game.items[slot];
          const icon = item === undefined ? null : data.itemIcon(item);
          return icon ? (
            <img key={slot} src={icon} alt="" title={data.itemName(item as number)} />
          ) : (
            <i key={slot} />
          );
        })}
      </span>
      <span className="idle-cell lpd">
        {ranked && (
          <>
            {game.lpChange === null ? (
              <span className="v none">{t('idle.recent.noLp')}</span>
            ) : (
              <span className={`v ${game.lpChange >= 0 ? 'up' : 'down'}`}>{signed(game.lpChange)}</span>
            )}
            <span className="k">{t('idle.recent.lpLabel')}</span>
          </>
        )}
      </span>
    </div>
  );
}
