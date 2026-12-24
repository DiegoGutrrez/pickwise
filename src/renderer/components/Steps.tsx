/**
 * The steps of a game, on the left of the header (D-124): the open one is part of the view below it, and
 * the live one says what the client is doing, the only place that does (D-123). Pickwise never accepts a
 * match.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppState, IdleStatus } from '../../shared/contract';
import { useEnv } from '../app/environment';
import { formatClock } from '../lib/format';
import { queueName, signed } from '../views/idle/text';
import { PositionIcon } from './icons';

const STEPS = ['home', 'picks', 'build', 'game'] as const;
export type Step = (typeof STEPS)[number];

export function Steps({
  state,
  live,
  reachable,
  open,
  onStep,
}: {
  state: AppState;
  /** The step whose view the phase shows. */
  live: Step;
  /** The steps that can be opened now, the live one included. */
  reachable: readonly Step[];
  /** The live step's view is the one on screen; false under the settings. */
  open: boolean;
  onStep: (step: Step) => void;
}) {
  const { t } = useTranslation();
  const { dot, announced, detail } = useClientStatus(state, live);

  return (
    <>
      <nav className="steps" aria-label={t('shell.steps')}>
        {STEPS.map((step) => (
          <button
            key={step}
            type="button"
            className={`tab${step === live ? ' live' : ''}`}
            aria-current={step === live && open ? 'page' : undefined}
            disabled={!reachable.includes(step)}
            onClick={() => onStep(step)}
          >
            {step === live && <span className={`status-dot ${dot}`} aria-hidden="true" />}
            {t(`shell.step.${step}`)}
            {step === live && detail && <span className="tab-more">{detail}</span>}
          </button>
        ))}
      </nav>
      {/* The ticking time stays out of the live region: only a change of status is announced. */}
      <span className="vh" aria-live="polite">
        {announced}
      </span>
    </>
  );
}

/** The live step's dot, what follows its name, and the status as it is announced. */
function useClientStatus(state: AppState, live: Step) {
  const { t } = useTranslation();
  const { client, phase, inGame } = state;
  const status = client.status === 'connected' && !inGame ? state.idle?.status : undefined;
  const now = useSeconds(status?.kind === 'queue' && status.since !== null);

  let dot = { disconnected: 'bg-muted', connecting: 'bg-warn', connected: 'bg-up' }[client.status];
  const say = (
    announced: string,
    detail: React.ReactNode = <span className="tab-text">{announced}</span>,
  ) => ({
    dot,
    announced,
    detail,
  });

  if (client.status !== 'connected') return say(t(`client.${client.status}`));
  if (live === 'picks' || live === 'build') return say(t('phase.champSelect'), null);
  if (live === 'game' && inGame) {
    if (inGame.gameTimeS === null) return say(t('inGame.loadingPhase'));
    const clock = formatClock(Math.floor(inGame.gameTimeS) * 1000);
    if (!inGame.paused) return say(t('phase.inGame'), clock);
    dot = 'bg-warn';
    return say(
      t('inGame.pausedPhase'),
      <>
        {clock}
        <span className="tab-text text-warn">{t('shell.paused')}</span>
      </>,
    );
  }

  switch (status?.kind) {
    case 'home':
      return say(t('idle.status.waiting'));
    case 'lobby': {
      const lobby = t('idle.status.lobby', { queue: queueName(t, status.queueId) });
      return say(
        lobby,
        <>
          <span className="tab-text">{lobby}</span>
          <Positions positions={status.positions} />
        </>,
      );
    }
    case 'queue': {
      const queueing = t('idle.status.queueingNoTime');
      return say(
        queueing,
        <>
          <span>
            {status.since
              ? t('idle.status.queueing', {
                  time: formatClock(Math.max(0, now - Date.parse(status.since))),
                })
              : queueing}
          </span>
          {status.estimateS !== null && (
            <span className="tab-estimate">
              {t('idle.status.estimate', { time: formatClock(status.estimateS * 1000) })}
            </span>
          )}
          <Positions positions={status.positions} />
        </>,
      );
    }
    case 'found': {
      dot = 'bg-up found';
      const found = t('idle.status.found');
      return say(found, <span className="text-up">{found}</span>);
    }
    case 'over': {
      const { game } = status;
      const result = game
        ? t(game.win ? 'idle.status.victory' : 'idle.status.defeat')
        : t('idle.status.over');
      return say(
        result,
        <>
          <span>{result}</span>
          {typeof game?.lpChange === 'number' && <LpChange lp={game.lpChange} />}
        </>,
      );
    }
    default:
      return say(t(`phase.${phase}`));
  }
}

/** The positions I queue for, as their icons in order. */
function Positions({ positions }: { positions: Extract<IdleStatus, { kind: 'lobby' }>['positions'] }) {
  const { t } = useTranslation();
  return (
    <span className="queued">
      {positions.map((position, index) =>
        position === 'FILL' ? (
          <span key={index}>{t('idle.status.fill')}</span>
        ) : (
          <span key={index} role="img" aria-label={t(`role.${position}`)} title={t(`role.${position}`)}>
            <PositionIcon role={position} />
          </span>
        ),
      )}
    </span>
  );
}

function LpChange({ lp }: { lp: number }) {
  const { t } = useTranslation();
  return <span className={lp >= 0 ? 'text-up' : 'text-down'}>{t('idle.recent.lp', { lp: signed(lp) })}</span>;
}

/** The clock, redrawn every second while `ticking`. */
function useSeconds(ticking: boolean): number {
  const { now } = useEnv();
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now();
}
