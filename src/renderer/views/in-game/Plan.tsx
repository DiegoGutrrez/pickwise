/* *In general*: the builds, the item order and the skill order, the same every game. */
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { useGameData, useIntent } from '../../app/environment';
import { formatCount, formatList, formatRate, formatShare, formatSigned, tone } from '../../lib/format';
import { GameIcon } from '../../components/icons';
import { SupportUpgrades } from '../../components/SupportUpgrades';
import type { InGameBuildView, InGamePlanView, InGameView, NeedKindDto } from '../../../shared/contract';
import { Item, Bar, Card, useHover } from './shared';
import { clock } from './text';

const ABILITIES = ['Q', 'W', 'E', 'R'] as const;
const LENGTHS = ['short', 'mid', 'long'] as const;
const SEPARATOR = '›';
const DOT = ' · ';
const LATER = 'later' as const;
const BOUGHT = 'bought' as const;
const NEXT = 'next' as const;
/** What an item gains or loses in this game shows from this many points. */
const SHOWN_POINTS = 0.5;
type Because = InGamePlanView['core']['items'][number]['because'];

export function Plan({ view }: { view: InGameView }) {
  const { t } = useTranslation();
  const data = useGameData();
  const selected = view.builds.find((build) => build.key === view.selectedBuildKey) ?? null;
  const header = (
    <div className="ig-ph">
      <span className="ig-side">{t('inGame.general')}</span>
      <h2>{t('inGame.builds')}</h2>
      {view.championId !== null && view.scope && (
        <span className="ig-sub ig-context">
          {t('inGame.context', {
            champion: data.championName(view.championId),
            role: t(`role.${view.scope.role}`).toLowerCase(),
            tier: t(`tier.${view.scope.tier}`),
            region: t(`region.${view.scope.region}`),
          })}
        </span>
      )}
    </div>
  );

  if (view.builds.length === 0) {
    if (view.loading || view.championId === null) return <Loading header={header} />;
    return (
      <>
        {header}
        <p className="ig-sub">{t('inGame.noBuilds')}</p>
      </>
    );
  }

  return (
    <>
      {view.paused && view.gameTimeS !== null && (
        <p className="ig-lost" role="status">
          {t('inGame.lost', { time: clock(view.gameTimeS) })}
        </p>
      )}
      {header}
      <div className="ig-tabrow">
        {view.championId !== null && (
          <GameIcon
            className="ig-champ"
            src={data.championIcon(view.championId)}
            alt={data.championName(view.championId)}
          />
        )}
        <div className="ig-tabcol">
          <Tabs view={view} />
          {selected && <Good build={selected} />}
        </div>
      </div>
      {view.plan && <Order plan={view.plan} started={view.gameTimeS !== null} />}
      {view.plan && view.plan.upgrades.length > 0 && (
        <div className="ig-sup">
          <h3>{t('supportItem.title')}</h3>
          <SupportUpgrades upgrades={view.plan.upgrades} />
        </div>
      )}
      {view.skills && view.championId !== null && (
        <Skills championId={view.championId} skills={view.skills} />
      )}
    </>
  );
}

function Tabs({ view }: { view: InGameView }) {
  const { t } = useTranslation();
  const data = useGameData();
  const intent = useIntent();
  return (
    <div className="ig-tabs" role="group" aria-label={t('inGame.builds')}>
      {view.builds.map((build) => (
        <button
          key={build.key}
          type="button"
          aria-pressed={build.key === view.selectedBuildKey}
          onClick={() => intent('selectLiveBuild', { variantKey: build.key })}
        >
          <span className="ig-t1">{build.name ?? data.runeName(build.keystoneId)}</span>
          <span className="ig-t2">
            <span className={tone(build.winRate)}>{formatRate(build.winRate)}%</span>
            {DOT}
            {formatCount(build.games)}
            {build.recommended && (
              <>
                {DOT}
                <span className="ig-rec">{t('inGame.rec')}</span>
              </>
            )}
            {build.fits && (
              <>
                {DOT}
                <span className="ig-gm">{t('inGame.fitsTag')}</span>
              </>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

/** What the build gives and how it does by game length. */
function Good({ build }: { build: InGameBuildView }) {
  const { t } = useTranslation();
  const hover = useHover();
  const lengths = build.byGameLength;
  const swing = lengths ? lengths.long.winRate - lengths.short.winRate : 0;
  const peak = swing > 1.5 ? 'late' : swing < -1.5 ? 'early' : 'steady';
  return (
    <div className="ig-good">
      {build.focus.length > 0 && (
        <span
          className="ig-foc"
          {...hover(
            <>
              <b>{t('inGame.focusTitle')}</b>
              <br />
              {t('inGame.focusTip')}
            </>,
          )}
        >
          {build.focus.map(({ axis, marks }) => {
            const name = t(`build.focus.${axis}`);
            return (
              <span key={axis} className="ig-fo">
                <span
                  className="ig-pips"
                  role="img"
                  aria-label={t('build.focusMarks', { axis: name, marks })}
                >
                  {[1, 2, 3].map((mark) => (
                    <i key={mark} className={mark <= marks ? 'on' : ''} />
                  ))}
                </span>
                {name}
              </span>
            );
          })}
        </span>
      )}
      {lengths && (
        <span
          className="ig-pk"
          {...hover(
            <>
              <b>{t('inGame.lengths')}</b>
              {LENGTHS.map((key) => (
                <Fragment key={key}>
                  <br />
                  {t(`inGame.length.${key}`)}{' '}
                  <b className={tone(lengths[key].winRate)}>{formatRate(lengths[key].winRate)}%</b>
                </Fragment>
              ))}
            </>,
          )}
        >
          <span className="ig-curve" aria-hidden="true">
            {LENGTHS.map((key) => (
              <i
                key={key}
                className={tone(lengths[key].winRate)}
                style={{ height: `${Math.max(10, Math.min(100, (lengths[key].winRate - 45) * 10))}%` }}
              />
            ))}
          </span>
          <span className="ig-sub">{t(`inGame.peak.${peak}`)}</span>
        </span>
      )}
    </div>
  );
}

function Order({ plan, started }: { plan: InGamePlanView; started: boolean }) {
  const { t } = useTranslation();
  const data = useGameData();
  const support = plan.start.items[0];
  const focused = plan.slots.some((slot) => slot.state === 'next');
  return (
    <div className="ig-slots">
      <div className="ig-slot">
        <h3>{t('inGame.start')}</h3>
        <div className="ig-core">
          {support && (
            <span className={`ig-st ${plan.start.bought ? 'is-done' : started ? 'is-later' : 'is-now'}`}>
              <Item id={support.itemId} />
              <span className="ig-name">{data.itemName(support.itemId)}</span>
            </span>
          )}
        </div>
      </div>
      <div className="ig-slot">
        <h3>
          {t('inGame.core')}
          {plan.core.winRate !== null && (
            <>
              {DOT}
              <span className={tone(plan.core.winRate)}>{formatRate(plan.core.winRate)}%</span>
            </>
          )}
        </h3>
        <div className="ig-core">
          {plan.core.items.map(({ itemId, state, use, because, insteadOf }) => {
            const shown = !started && state === 'next' ? LATER : state;
            return (
              <span
                key={itemId}
                className={`ig-st ${shown === 'bought' ? 'is-done' : shown === 'next' ? 'is-now' : 'is-later'}`}
              >
                <Item id={itemId} />
                <span className="ig-name">{data.itemName(itemId)}</span>
                {use && (
                  <span
                    className="ig-k ig-gm"
                    title={
                      insteadOf === null
                        ? undefined
                        : t('inGame.insteadOf', { name: data.itemName(insteadOf) })
                    }
                  >
                    <Use use={use} because={because} />
                  </span>
                )}
                {shown !== 'later' && <span className="sr-only">{t(`inGame.state.${shown}`)}</span>}
              </span>
            );
          })}
        </div>
        {!started && (
          <p className="ig-prog">
            {t('inGame.startsWith', {
              list: formatList(
                plan.start.items.map(({ itemId, count }) =>
                  count > 1 ? `${count}× ${data.itemName(itemId)}` : data.itemName(itemId),
                ),
              ),
            })}
          </p>
        )}
      </div>
      {plan.slots.map(({ slot, state: place, options }) => (
        <div
          key={slot}
          className={`ig-slot${place === 'next' ? ' is-next' : place === 'later' && focused ? ' is-after' : ''}`}
        >
          <h3>{t('inGame.slot', { slot })}</h3>
          <div className="ig-copt">
            {options.map((option) => {
              const name = data.itemName(option.itemId);
              const state = option.bought ? BOUGHT : option.next && started ? NEXT : null;
              const tip = [
                name,
                option.pickRate !== null && t('inGame.pickTip', { share: formatShare(option.pickRate) }),
                option.laterSlot && t('inGame.laterSlot', { slot: option.laterSlot }),
                option.situational && t('inGame.situationalTip'),
                option.gamePoints !== null &&
                  Math.abs(option.gamePoints) >= SHOWN_POINTS &&
                  t('inGame.gameTip', { points: formatSigned(option.gamePoints) }),
              ];
              return (
                <span
                  key={option.itemId}
                  className={`ig-op${option.own ? ' own' : ''}${option.recommended && !option.bought ? ' pick' : ''}${option.use ? ' asked' : ''}${
                    state === 'bought' ? ' is-done' : state === 'next' ? ' is-now' : ''
                  }`}
                  title={tip.filter(Boolean).join('\n')}
                >
                  <span className="ig-ic">
                    <Item id={option.itemId} title={false} />
                  </span>
                  <span className="ig-ot">
                    <span className="ig-name">{name}</span>
                    {state && <span className="sr-only">{t(`inGame.state.${state}`)}</span>}
                    {option.use ? (
                      <span className="ig-k ig-gm">
                        <Use use={option.use} because={option.because} />
                      </span>
                    ) : option.recommended && !option.own ? (
                      <span className="ig-k ig-gm">{t('inGame.betterHere')}</span>
                    ) : (
                      option.situational && <span className="ig-k">{t('inGame.situational')}</span>
                    )}
                  </span>
                  {option.winRate !== null && (
                    <span className={`ig-v ${tone(option.winRate)}`}>{formatRate(option.winRate)}%</span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** What this game asks for and an item answers, with the enemy ahead of the rest if there is one. */
function Use({ use, because }: { use: NeedKindDto; because: Because }) {
  const { t } = useTranslation();
  const data = useGameData();
  const text = t(`inGame.use.${use}`);
  if (!because) return text;
  return t('inGame.because', {
    use: text,
    champion: data.championName(because.championId),
    kills: because.kills,
    deaths: because.deaths,
  });
}

function Skills({ championId, skills }: { championId: number; skills: NonNullable<InGameView['skills']> }) {
  const { t } = useTranslation();
  const { bundle } = useGameData();
  const intent = useIntent();
  const abilities = bundle?.abilities?.[championId];
  const order = skills.orders[skills.selected];
  if (!order) return null;
  return (
    <div className="ig-dsk">
      <div className="ig-dsk-h">
        <h2>{t('inGame.skills')}</h2>
        <span className="ig-seg">
          {skills.orders.map((o, index) => (
            <button
              key={index}
              type="button"
              aria-pressed={index === skills.selected}
              onClick={() => intent('selectSkillOrder', { index })}
            >
              {o.maxOrder.join(` ${SEPARATOR} `)}{' '}
              {o.winRate !== null && <span className={tone(o.winRate)}>{formatRate(o.winRate)}%</span>}
            </button>
          ))}
        </span>
      </div>
      <div className="ig-dsk-b">
        <span className="ig-maxo">
          {order.maxOrder.map((key, index) => (
            <Fragment key={key}>
              {index > 0 && <span className="ig-gt">{SEPARATOR}</span>}
              <span className="ig-ab" title={abilities?.[key]?.name}>
                <GameIcon src={abilities?.[key]?.icon ?? null} alt={abilities?.[key]?.name ?? key} />
                <i>{key}</i>
              </span>
            </Fragment>
          ))}
        </span>
        {order.winRate !== null && (
          <span className={`ig-wr ${tone(order.winRate)}`}>{formatRate(order.winRate)}%</span>
        )}
        <div
          className="ig-g18"
          role="img"
          aria-label={t('inGame.skillGrid', { sequence: skills.sequence.join(' ') })}
        >
          {ABILITIES.map((key) => (
            <Fragment key={key}>
              <span className="ig-key">{key}</span>
              {skills.sequence.map((point, index) => {
                const on = point === key;
                return (
                  <span
                    key={index}
                    className={`ig-c${on ? ' on' : ''}${on && key === 'R' ? ' ult' : ''}${
                      on && index < skills.done ? ' spent' : ''
                    }${on && index === skills.done ? ' upnext' : ''}`}
                  >
                    {on && index + 1}
                  </span>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

function Loading({ header }: { header: React.ReactNode }) {
  const { t } = useTranslation();
  const option = (key: number) => (
    <span key={key} className="ig-op" aria-hidden="true">
      <Card w={46} h={46} />
      <span>
        <Bar w="60%" h={14} />
        <span className="ig-gap" />
        <Bar w="80%" h={10} />
      </span>
    </span>
  );
  return (
    <div aria-busy="true">
      {header}
      <div className="ig-tabs">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="ig-sktab">
            <Bar w={110} h={14} />
            <span className="ig-gap" />
            <Bar w={80} h={10} />
          </span>
        ))}
      </div>
      <div className="ig-good">
        <Bar w={320} h={13} />
        <Bar w={260} h={10} />
      </div>
      <div className="ig-slots">
        <div className="ig-slot">
          <h3>{t('inGame.start')}</h3>
          <Card w={58} h={58} />
        </div>
        <div className="ig-slot">
          <h3>{t('inGame.core')}</h3>
          <div className="ig-core">
            {[0, 1, 2].map((index) => (
              <Card key={index} w={58} h={58} />
            ))}
          </div>
        </div>
        {[4, 5, 6].map((slot) => (
          <div key={slot} className="ig-slot">
            <h3>{t('inGame.slot', { slot })}</h3>
            <div className="ig-copt">{[0, 1, 2].map(option)}</div>
          </div>
        ))}
      </div>
      <div className="ig-dsk">
        <div className="ig-dsk-h">
          <h2>{t('inGame.skills')}</h2>
          <Bar w={300} h={22} />
        </div>
        <div className="ig-dsk-b">
          <Bar w={150} h={40} />
          <Card w={680} h={105} />
        </div>
      </div>
    </div>
  );
}
