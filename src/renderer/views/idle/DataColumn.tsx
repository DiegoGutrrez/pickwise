/** The data column: patch and filters, the only refresh button, the sources, trends and my champions. */
import { useTranslation } from 'react-i18next';
import type { AppState, IdleView, SourceHealthDto } from '../../../shared/contract';
import { useEnv, useGameData, useIntent } from '../../app/environment';
import { SkeletonRows } from '../../components/data';
import { PositionIcon } from '../../components/icons';
import { formatCount, formatRate, formatSigned, tone } from '../../lib/format';
import { ChampionIcon, LineIcon } from './bits';
import { when } from './text';

const STALE_MS = 24 * 60 * 60 * 1000;
const WAYS = ['rising', 'falling'] as const;
const SIDES = ['best', 'worst'] as const;
type IdleRole = IdleView['positions']['role'];

export function DataColumn({ state, idle }: { state: AppState; idle: IdleView }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { now } = useEnv();
  const { tier, region, patch } = state.filters;
  const { sources, refreshing } = state.data;
  const scope = { tier: t(`tier.${tier}`), region: t(`region.${region}`) };
  const isOld = (source: SourceHealthDto) =>
    source.lastSuccessAt !== null && now() - Date.parse(source.lastSuccessAt) >= STALE_MS;

  return (
    <aside className="idle-col idle-data scroll-thin" aria-label={t('idle.data.title')}>
      <div className="idle-dhead">
        <div className="patch">{patch ? t('idle.data.patch', { patch }) : t('idle.data.patchUnknown')}</div>
        {idle.status.kind !== 'inGame' && (
          <button
            type="button"
            className="btn"
            disabled={refreshing}
            onClick={() => intent('refreshData', {})}
          >
            {t(refreshing ? 'idle.data.refreshing' : 'idle.data.refresh')}
          </button>
        )}
      </div>

      <div className="idle-srcs">
        {sources.map((source) => (
          <Source
            key={source.source}
            source={source}
            scope={scope}
            old={isOld(source)}
            busy={refreshing || idle.trendsLoading}
          />
        ))}
      </div>
      <Trends idle={idle} />
      <div className="idle-duo">
        <Champions champions={idle.champions} role={idle.positions.role} />
        <Matchups matchups={idle.matchups} role={idle.positions.role} />
      </div>
    </aside>
  );
}

function Source({
  source,
  scope,
  old,
  busy,
}: {
  source: SourceHealthDto;
  scope: { tier: string; region: string };
  old: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const { now } = useEnv();
  const { enabled, role, lacks, status, games, lastSuccessAt } = source;
  const down = enabled && (status === 'broken' || status === 'blocked');
  const standby = !enabled || role !== 'combined';
  // Placeholders only for a source nothing is known about, while it is being asked (D-048).
  const loading = !standby && status === null && lastSuccessAt === null && busy;

  let dot = status === 'warning' ? 'wait' : status === null ? 'off' : '';
  let line: string;
  let tint = '';
  if (!enabled) line = t('idle.data.off');
  else if (down) {
    [dot, tint] = ['bad', 'bad'];
    line = t(status === 'blocked' ? 'idle.data.blocked' : 'idle.data.down');
  } else if (lacks) line = t(`idle.data.lacks.${lacks}`, scope);
  else if (standby) line = t('idle.data.fallback');
  else if (loading) line = t('idle.data.downloading');
  else if (games !== null) line = t('idle.data.games', { count: games, formatted: formatCount(games) });
  else if (status === null) line = t('idle.data.notAsked');
  else line = t(status === 'warning' ? 'idle.data.warning' : 'idle.data.noGames');
  if (standby && !down) dot = 'off';

  return (
    <div className="idle-src">
      <span className={`idle-dot ${dot}`} aria-hidden="true" />
      <span>
        <b>{t(`source.${source.source}`)}</b>
        <span className={tint}>{line}</span>
      </span>
      <span className="r">
        {loading ? (
          <i className="sk idle-sk" aria-hidden="true" />
        ) : standby && !down ? (
          <span>{t(lacks && enabled ? 'idle.data.notUsed' : 'idle.data.standby')}</span>
        ) : (
          lastSuccessAt && <span className={old ? 'warn' : ''}>{when(t, lastSuccessAt, now())}</span>
        )}
      </span>
    </div>
  );
}

function Row({
  championId,
  meta,
  children,
}: {
  championId: number;
  meta: React.ReactNode;
  children: React.ReactNode;
}) {
  const { championName } = useGameData();
  return (
    <div className="idle-row">
      <ChampionIcon id={championId} />
      <span className="who">
        <span className="name">{championName(championId)}</span>
        <span className="meta">{meta}</span>
      </span>
      <span className="num">{children}</span>
    </div>
  );
}

function Trends({ idle }: { idle: IdleView }) {
  const { t } = useTranslation();
  const { trends, trendsLoading } = idle;
  if (!trends && !trendsLoading) return null;
  return (
    <div className="idle-section">
      <h2>
        {trends ? <PositionIcon role={trends.role} /> : <LineIcon name="trend" />}
        {trends
          ? t('idle.trends.title', {
              role: t(`role.${trends.role}`),
              patch: trends.patch,
              previous: trends.previousPatch,
            })
          : t('idle.trends.titleEmpty')}
      </h2>
      <div className="idle-duo tight">
        {WAYS.map((way) => (
          <div key={way}>
            <h3 className={way === 'rising' ? 'up' : 'down'}>
              <LineIcon name={way === 'rising' ? 'trend' : 'down'} className="idle-arrow" />
              {t(`idle.trends.${way}`)}
            </h3>
            {trends ? (
              trends[way].map((trend) => (
                <Row
                  key={trend.championId}
                  championId={trend.championId}
                  meta={t('idle.trends.now', { rate: formatRate(trend.wr) })}
                >
                  <span className={`wr ${trend.change >= 0 ? 'up' : 'down'}`}>
                    {formatSigned(trend.change)}
                  </span>
                  <span className="sub">{t('idle.trends.points')}</span>
                </Row>
              ))
            ) : (
              <SkeletonRows count={3} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Champions({ champions, role }: { champions: IdleView['champions']; role: IdleRole }) {
  const { t } = useTranslation();
  const position = t(`role.${role}`).toLowerCase();
  const note = champions ? t('idle.champions.note') : t('idle.champions.emptyRole', { role: position });
  return (
    <div>
      <h2>
        <PositionIcon role={role} />
        {t('idle.champions.title', { role: position })}
      </h2>
      <p className="idle-hint">{note}</p>
      {champions?.rows.map((row) => (
        <Row
          key={row.championId}
          championId={row.championId}
          meta={
            <>
              {row.favorite && (
                <span className="badge" data-k="favorite">
                  {t('idle.champions.favorite')}
                </span>
              )}
              <span>{t('idle.champions.games', { count: row.games })}</span>
              {row.mastery !== null && <span>{t('idle.champions.mastery', { level: row.mastery })}</span>}
            </>
          }
        >
          <span className={`wr ${tone((100 * row.wins) / row.games)}`}>
            {formatRate((100 * row.wins) / row.games)}
            <small>{t('format.percentSign')}</small>
          </span>
        </Row>
      ))}
    </div>
  );
}

function Matchups({ matchups, role }: { matchups: IdleView['matchups']; role: IdleRole }) {
  const { t } = useTranslation();
  const note = matchups
    ? t('idle.matchups.note')
    : t('idle.matchups.emptyRole', { role: t(`role.${role}`).toLowerCase() });
  return (
    <div>
      <h2>
        <LineIcon name="swords" />
        {t('idle.matchups.title')}
      </h2>
      <p className="idle-hint">{note}</p>
      {matchups &&
        SIDES.map(
          (way) =>
            matchups[way].length > 0 && (
              <div key={way}>
                <h3>{t(`idle.matchups.${way}`)}</h3>
                {matchups[way].map(({ championId, wins, losses }) => {
                  const rate = (100 * wins) / (wins + losses);
                  return (
                    <Row
                      key={championId}
                      championId={championId}
                      meta={t('idle.champions.games', { count: wins + losses })}
                    >
                      <span className={`wr ${tone(rate)}`}>
                        {t('idle.matchups.record', { wins, losses })}
                      </span>
                      <span className="sub">{t('idle.matchups.won', { rate: formatCount(rate) })}</span>
                    </Row>
                  );
                })}
              </div>
            ),
        )}
    </div>
  );
}
