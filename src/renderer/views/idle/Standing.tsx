/** The chart of my Solo/Duo LP over time, with my rank and my positions beside it. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { IdleRank, IdleView } from '../../../shared/contract';
import { useEnv, useGameData } from '../../app/environment';
import { useTip } from '../../components/overlays';
import { formatRate, tone } from '../../lib/format';
import { LineIcon } from './bits';
import { Positions } from './Positions';
import { divisionName, signed, when } from './text';

export function Standing({ idle }: { idle: IdleView }) {
  const { t } = useTranslation();
  const { assets } = useEnv();
  const { chart, chartLines, rank } = idle;
  const drawn = chart.length >= 2;
  return (
    <div className={`idle-blk idle-standing${rank ? '' : ' alone'}`}>
      <div>
        <h2>
          <LineIcon name="chart" />
          {t('idle.chart.title')}
        </h2>
        {drawn ? (
          <LpChart points={chart} lines={chartLines} />
        ) : (
          <p className="idle-empty">{t('idle.chart.empty')}</p>
        )}
      </div>
      {rank && (
        <div>
          <h2>
            <img className="idle-hi" src={assets.rankCrest(rank.tier)} alt="" />
            {t('idle.rank.title')}
          </h2>
          <Rank rank={rank} />
        </div>
      )}
      <Positions positions={idle.positions} />
    </div>
  );
}

function Rank({ rank }: { rank: IdleRank }) {
  const { t } = useTranslation();
  const { assets } = useEnv();
  const games = rank.wins + rank.losses;
  const ranked = rank.tier !== 'UNRANKED';
  return (
    <>
      <div className="idle-rankhead">
        {ranked && <img className="idle-emblem" src={assets.emblem(rank.tier)} alt="" />}
        <div className="idle-rank">
          <span className="idle-tier">{divisionName(t, rank.tier, rank.division)}</span>
          {ranked && (
            <span className="idle-lp">
              <b>{t('idle.rank.lp', { lp: rank.lp })}</b>
              {rank.next && (
                <>
                  {t('idle.rank.toNext', { lp: rank.next.lp })}
                  <img className="idle-crest" src={assets.rankCrest(rank.next.tier)} alt="" />
                  {divisionName(t, rank.next.tier, rank.next.division)}
                </>
              )}
            </span>
          )}
        </div>
      </div>
      {rank.next && (
        <div className="idle-lpbar" aria-hidden="true">
          <i style={{ width: `${String(Math.min(100, Math.max(0, rank.lp)))}%` }} />
        </div>
      )}
      {games > 0 && (
        <p className="idle-record">
          {t('idle.rank.record', { wins: rank.wins, losses: rank.losses })},{' '}
          <span className={`wr ${tone((100 * rank.wins) / games)}`}>
            {formatRate((100 * rank.wins) / games)}
            <small>{t('format.percentSign')}</small>
          </span>
        </p>
      )}
    </>
  );
}

const PAD = 6;
const LABEL_WIDTH = 90;

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 600, height: 150 });
  useEffect(() => {
    const element = ref.current;
    // jsdom has no ResizeObserver: the chart keeps its default size.
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

function LpChart({ points, lines }: { points: IdleView['chart']; lines: IdleView['chartLines'] }) {
  const { t } = useTranslation();
  const { assets, now } = useEnv();
  const { championName } = useGameData();
  const tip = useTip();
  const { ref, width, height } = useSize();
  const [hover, setHover] = useState<number | null>(null);
  const dot = useRef<SVGCircleElement>(null);

  const last = points.length - 1;
  const values = points.map((point) => point.value);
  const low = Math.min(...values) - 12;
  const high = Math.max(...values) + 12;
  const x = (index: number) => PAD + (index * (width - 2 * PAD)) / last;
  const y = (value: number) => PAD + ((high - value) * (height - 2 * PAD)) / (high - low);
  const at = (index: number) => points[index] as IdleView['chart'][number];
  const path = points.map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`);
  const nameOf = (index: number) => {
    const point = at(index);
    return `${divisionName(t, point.tier, point.division)}, ${t('idle.rank.lp', { lp: point.lp })}`;
  };

  useEffect(() => {
    if (hover === null || !dot.current) return;
    const point = points[hover];
    if (!point) return;
    tip.show(
      dot.current,
      <>
        {point.championId !== null && (
          <>
            <b className={point.win ? 'up' : 'down'}>
              {t(point.win ? 'idle.status.victory' : 'idle.status.defeat')}
            </b>{' '}
            {t('idle.chart.as', { champion: championName(point.championId) })}
            {point.change !== null && (
              <>
                {', '}
                <span className={point.change >= 0 ? 'up' : 'down'}>
                  {t('idle.recent.lp', { lp: signed(point.change) })}
                </span>
              </>
            )}
            <br />
          </>
        )}
        {divisionName(t, point.tier, point.division)}, {t('idle.rank.lp', { lp: point.lp })}
        <br />
        <span className="text-muted">{when(t, point.at, now())}</span>
      </>,
    );
    return () => tip.hide();
  }, [hover, points, tip, t, championName, now]);

  return (
    <div className="idle-chart" ref={ref}>
      <svg
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        role="img"
        aria-label={t('idle.chart.label', { count: points.length, from: nameOf(0), to: nameOf(last) })}
      >
        {lines.map((line) => {
          // The label goes on the side where the LP line is further away from it.
          const near = (part: IdleView['chart']) =>
            Math.min(...part.map((p) => Math.abs(p.value - line.value)));
          const right = near(points.slice(-6)) > near(points.slice(0, 6));
          const left = right ? width - LABEL_WIDTH : 0;
          return (
            <g key={line.value}>
              <line className="grid" x1={0} x2={width} y1={y(line.value)} y2={y(line.value)} />
              <image
                href={assets.rankCrest(line.tier)}
                width={14}
                height={14}
                x={left}
                y={y(line.value) - 18}
              />
              <text x={left + 18} y={y(line.value) - 7}>
                {divisionName(t, line.tier, line.division)}
              </text>
            </g>
          );
        })}
        <path
          className="area"
          d={`M${path.join(' L')} L${String(x(last))},${String(height)} L${String(x(0))},${String(height)}Z`}
        />
        <polyline className="line" points={path.join(' ')} />
        <circle className="now" cx={x(last)} cy={y(at(last).value)} r={5} />
        {hover !== null && points[hover] && (
          <g>
            <line className="hx" x1={x(hover)} x2={x(hover)} y1={0} y2={height} />
            <circle ref={dot} className="hd" cx={x(hover)} cy={y(at(hover).value)} r={5} />
          </g>
        )}
        <rect
          className="hit"
          width={width}
          height={height}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const index = Math.round(((event.clientX - box.left - PAD) / (box.width - 2 * PAD)) * last);
            setHover(Math.max(0, Math.min(last, index)));
          }}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
    </div>
  );
}
