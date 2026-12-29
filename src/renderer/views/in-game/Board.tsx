/* The band under the builds: gold by lane, the gold difference over time and the next objectives. */
import { Trans, useTranslation } from 'react-i18next';
import { useEnv, useGameData, type StatIconName } from '../../app/environment';
import { GameIcon, PositionIcon } from '../../components/icons';
import { DAMAGE_BG, DAMAGE_KINDS, DAMAGE_TEXT } from '../../lib/damage';
import { formatCount, formatShare } from '../../lib/format';
import type { DamageSplitView, InGameBoardView } from '../../../shared/contract';
import { Champion, Bar, Card, Dot, useHover } from './shared';
import { clock, differenceTone, goldDifference } from './text';

/** The gold difference that fills a lane's bar. */
const LANE_FULL = 3500;
const SOON_S = 90;
const MINE = 'ig-face';
const THEIRS = 'ig-face theirs';
const HALVES = ['above', 'below'] as const;
const BOLD = { b: <b /> };
const TEAMS = ['theirs', 'ours'] as const;

type Mark = InGameBoardView['marks'][number];
type Objective = InGameBoardView['objectives'][number];

const ICONS: Record<Mark['kind'], StatIconName> = {
  dragon: 'objDragon',
  elder: 'objDragon',
  baron: 'objBaron',
  herald: 'objHerald',
  grubs: 'objGrubs',
  turret: 'objTower',
  inhibitor: 'objTower',
};

export function Board({ board }: { board: InGameBoardView | null }) {
  return (
    <div className="ig-bd">
      <div>
        <Lanes board={board} />
      </div>
      <div>
        <Chart board={board} />
      </div>
      <div className="ig-objs-w">
        <Objectives board={board} />
        {board && (board.damage.ours || board.damage.theirs) && <Damage damage={board.damage} />}
      </div>
    </div>
  );
}

function Lanes({ board }: { board: InGameBoardView | null }) {
  const { t } = useTranslation();
  const data = useGameData();
  const hover = useHover();
  const face = (id: number | null, theirs = false) =>
    id === null ? <span className="ph" /> : <Champion id={id} className={theirs ? THEIRS : MINE} />;
  return (
    <>
      <div className="ig-bh">
        <h3>{t('inGame.lanes')}</h3>
      </div>
      <div className="ig-lanes">
        {!board || board.lanes.length === 0
          ? [0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="ig-ln">
                <Dot size={30} />
                <Dot size={16} />
                <Dot size={30} />
                <Bar w="100%" h={8} />
                <Bar w={40} h={12} />
              </div>
            ))
          : board.lanes.map((lane) => {
              const difference = lane.mineGold - lane.theirGold;
              const width = `${Math.min(50, (Math.abs(difference) / LANE_FULL) * 50)}%`;
              const name = (id: number | null) => (id === null ? '' : data.championName(id));
              return (
                <div
                  key={lane.role}
                  className={`ig-ln${lane.isMe ? ' me' : ''}`}
                  {...hover(
                    <>
                      <Trans
                        i18nKey="inGame.tipLane"
                        values={{
                          mine: name(lane.mine),
                          mineGold: formatCount(lane.mineGold),
                          theirs: name(lane.theirs),
                          theirGold: formatCount(lane.theirGold),
                        }}
                        components={BOLD}
                      />
                      <br />
                      <span className="tsrc">{t('inGame.tipLaneText')}</span>
                    </>,
                  )}
                >
                  {/* Mine on the right, the side the bar grows to when I am ahead (D-141). */}
                  {face(lane.theirs, true)}
                  <PositionIcon role={lane.role} />
                  {face(lane.mine)}
                  <span className="ig-dv">
                    <i className={difference >= 0 ? 'ahead' : 'behind'} style={{ width }} />
                  </span>
                  <span className={`ig-v ${differenceTone(difference)}`}>{goldDifference(difference)}</span>
                </div>
              );
            })}
      </div>
    </>
  );
}

/** The chart's vertical range and the values its lines mark. */
function scale(values: number[]) {
  const top = Math.max(2000, Math.ceil(Math.max(0, ...values) / 2000) * 2000);
  const bottom = Math.min(-2000, Math.floor(Math.min(0, ...values) / 2000) * 2000);
  const step = Math.max(2000, Math.ceil((top - bottom) / 8000) * 2000);
  const ticks: number[] = [];
  for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) ticks.push(v);
  return { top, bottom, ticks };
}

function Chart({ board }: { board: InGameBoardView | null }) {
  const { t } = useTranslation();
  const env = useEnv();
  const hover = useHover();
  const points = board?.history ?? [];
  const last = points[points.length - 1];
  const header = (
    <div className="ig-bh">
      <h3>{t('inGame.chart')}</h3>
      {last && (
        <span className={`ig-now ${differenceTone(last.difference)}`}>{goldDifference(last.difference)}</span>
      )}
    </div>
  );
  if (!last || last.timeS <= 0) {
    return (
      <>
        {header}
        <div className="ig-chart">
          <div className="ig-empty">{t('inGame.chartEmpty')}</div>
        </div>
      </>
    );
  }

  const { top, bottom, ticks } = scale(points.map((p) => p.difference));
  const x = (timeS: number) => (timeS / last.timeS) * 100;
  const y = (value: number) => ((top - value) / (top - bottom)) * 100;
  const line = points.map((p) => `${x(p.timeS).toFixed(2)},${y(p.difference).toFixed(2)}`).join(' ');
  const area = `${x(points[0]!.timeS)},${y(0)} ${line} 100,${y(0)}`;
  const every = last.timeS > 1800 ? 600 : 300;
  const minutes: number[] = [];
  for (let at = 0; at <= last.timeS; at += every) minutes.push(at);

  return (
    <>
      {header}
      <div
        className="ig-chart"
        {...hover(
          <>
            <b>{t('inGame.tipChart')}</b>
            <br />
            {t('inGame.tipChartText')}
          </>,
        )}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={t('inGame.chartAria', { difference: goldDifference(last.difference) })}
        >
          <defs>
            <clipPath id="ig-above">
              <rect x="0" y="0" width="100" height={y(0)} />
            </clipPath>
            <clipPath id="ig-below">
              <rect x="0" y={y(0)} width="100" height={100 - y(0)} />
            </clipPath>
          </defs>
          {ticks.map((value) => (
            <line
              key={value}
              className={value === 0 ? 'zero' : 'gridline'}
              x1="0"
              x2="100"
              y1={y(value)}
              y2={y(value)}
            />
          ))}
          {HALVES.map((half) => (
            <g key={half} clipPath={`url(#ig-${half})`} className={half}>
              <polygon points={area} />
              <polyline points={line} />
            </g>
          ))}
        </svg>
        {ticks.map((value) => (
          <span key={value} className="ig-yl" style={{ top: `${y(value)}%` }}>
            {value === 0 ? 0 : `${value > 0 ? '+' : '−'}${Math.abs(value / 1000)}k`}
          </span>
        ))}
        {minutes.map((at) => (
          <span key={at} className="ig-xl" style={{ left: `${x(at)}%` }}>
            {clock(at)}
          </span>
        ))}
        {board!.marks.map((mark, index) => {
          const label = `${clock(mark.timeS)} · ${t(`inGame.mark.${mark.kind}`)} (${t(mark.ours ? 'inGame.ours' : 'inGame.theirs')})`;
          return (
            <span
              key={index}
              className={`ig-ev ${mark.ours ? 'ours' : 'theirs'}`}
              style={{ left: `${Math.min(100, x(mark.timeS))}%` }}
              title={label}
            >
              <GameIcon src={env.assets.statIcon(ICONS[mark.kind])} alt={label} />
            </span>
          );
        })}
      </div>
    </>
  );
}

function Objectives({ board }: { board: InGameBoardView | null }) {
  const { t } = useTranslation();
  if (board?.objectives.length === 0) return null;
  return (
    <>
      <h3>{t('inGame.objectives')}</h3>
      <div className="ig-objs">
        {board ? (
          board.objectives.map((objective) => <Row key={objective.kind} objective={objective} />)
        ) : (
          <>
            <Card w="100%" h={44} />
            <Card w="100%" h={44} />
            <Card w="100%" h={44} />
          </>
        )}
      </div>
    </>
  );
}

function Row({ objective }: { objective: Objective }) {
  const { t } = useTranslation();
  const env = useEnv();
  const { kind, inS, atS, taken, souls } = objective;
  const state = inS === null ? ' gone' : inS <= SOON_S ? ' soon' : '';
  /* The clock times are on hover: the countdown is what matters. */
  const tip = [
    atS !== null && inS !== 0 && t('inGame.at', { time: clock(atS) }),
    taken && t(taken.ours ? 'inGame.takenUs' : 'inGame.takenThem', { time: clock(taken.timeS) }),
  ];
  return (
    <div className={`ig-ob${state}`} title={tip.filter(Boolean).join('\n')}>
      <GameIcon src={env.assets.statIcon(ICONS[kind])} />
      <span>
        <span className="ig-n">{t(`inGame.objective.${kind}`)}</span>
        {souls && (
          <span className="ig-d">{t('inGame.souls', { ours: souls.ours, theirs: souls.theirs })}</span>
        )}
        {inS === null && <span className="ig-d">{t('inGame.taken')}</span>}
      </span>
      {inS !== null && (
        <span className={`ig-v${inS === 0 ? ' up' : ''}`}>{inS === 0 ? t('inGame.up') : clock(inS)}</span>
      )}
    </div>
  );
}

/** How the damage of each team usually splits, in thin lines (D-158). On hover, who deals it. */
function Damage({ damage }: { damage: InGameBoardView['damage'] }) {
  const { t } = useTranslation();
  const data = useGameData();
  const hover = useHover();
  return (
    <div className="ig-dm">
      {TEAMS.map((team) => {
        const of = damage[team];
        if (!of) return null;
        const most = of.champions[0]?.share ?? 1;
        const name = t(`inGame.team.${team}`);
        return (
          <div
            key={team}
            className="ig-dm-r"
            {...hover(
              <>
                <b>{name}</b>
                {of.champions.map(({ championId, share, split }, index) => (
                  <div key={index} className="ig-dm-c">
                    {championId === null ? <span /> : <Champion id={championId} />}
                    <span>{championId !== null && data.championName(championId)}</span>
                    <Split split={split} width={share / most} />
                    <span>{t('build.pct', { pct: formatShare(share) })}</span>
                  </div>
                ))}
              </>,
            )}
          >
            <span>{name}</span>
            <Split split={of.split} />
            <span className="ig-dm-n">
              <span className={DAMAGE_TEXT.physical}>
                {t('inGame.adShare', { pct: formatShare(of.split.physical) })}
              </span>
              <span className={DAMAGE_TEXT.magic}>
                {t('inGame.apShare', { pct: formatShare(of.split.magic) })}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Split({ split, width = 1 }: { split: DamageSplitView; width?: number }) {
  return (
    <span className="dmg" style={{ width: `${width * 100}%` }} aria-hidden="true">
      {DAMAGE_KINDS.map(
        (kind) =>
          split[kind] > 0 && (
            <i key={kind} className={DAMAGE_BG[kind]} style={{ width: `${split[kind] * 100}%` }} />
          ),
      )}
    </span>
  );
}
