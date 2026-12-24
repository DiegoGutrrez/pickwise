import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEnv, useIntent } from '../../app/environment';
import { dataAge } from '../../lib/format';
import type { SourceId, AppState } from '../../../shared/contract';
import { SettingRow, Switch } from './controls';
import { InitialOpenSource } from './health/open-source';
import { SourceHealthDetail } from './health/SourceHealthDetail';
import { usePending } from './usePending';

type Health = AppState['data']['sources'][number];

const DOT = { ok: 'ok', warning: 'warn', broken: 'bad', blocked: 'bad' } as const;

// Class names, kept out of the JSX.
const MAIN = 'main' as const;
const BEFORE = ' drop-before';
const AFTER = ' drop-after';
const GAMES = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** `order` with `id` moved to `index`. */
export function moveSource(order: readonly SourceId[], id: SourceId, index: number): SourceId[] {
  const rest = order.filter((other) => other !== id);
  rest.splice(index, 0, id);
  return rest;
}

const NO_DATA = { rank: 'noRank', region: 'noRegion', patch: 'noPatch' } as const;

/** The role word of a source (D-046), from its settings and health. */
export function sourceRole(health: Health | undefined, enabled: boolean, combine: boolean, leadId?: string) {
  if (!enabled) return 'off';
  if (!health) return 'standby';
  if (health.status === 'broken' || health.status === 'blocked') return 'skipped';
  if (health.role === 'combined') {
    if (!combine) return 'main';
    return health.source === leadId ? 'lead' : 'combined';
  }
  if (health.lacks) return NO_DATA[health.lacks];
  if (health.role === 'fallback') return combine ? 'fallbackOnly' : 'fallback';
  return 'standby';
}

export function SourcesSection({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const intent = useIntent();
  const { combine } = state.settings.sources;
  const [order, sendOrder] = usePending(state.settings.sources.order);
  const [enabled, sendEnabled] = usePending(state.settings.sources.enabled);
  const byId = new Map(state.data.sources.map((source) => [source.source, source]));
  const combined = order.filter((id) => {
    const health = byId.get(id);
    const failed = health?.status === 'broken' || health?.status === 'blocked';
    return enabled[id] && health?.role === 'combined' && !failed;
  });

  const [open, setOpen] = useState<SourceId | null>(useContext(InitialOpenSource));
  const detailId = useId();
  const main = order.find((id) => enabled[id]) ?? null;

  const [dragged, setDragged] = useState<SourceId | null>(null);
  const [drop, setDrop] = useState<{ id: SourceId; after: boolean } | null>(null);
  // Moving a row moves its DOM node, which drops the focus: give it back to the handle once main answers.
  const handles = useRef(new Map<SourceId, HTMLButtonElement>());
  const refocus = useRef<SourceId | null>(null);
  const orderKey = order.join();
  useEffect(() => {
    if (refocus.current) handles.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [orderKey]);

  const reorder = (next: SourceId[]) => {
    if (next.join() !== orderKey) sendOrder(next, { sources: { order: next } });
  };
  const endDrag = () => {
    setDragged(null);
    setDrop(null);
  };

  return (
    <>
      <p className="st-lead">{t('settings.sources.lead')}</p>
      <SettingRow
        title={t('settings.sources.combine')}
        description={t(combine ? 'settings.sources.combineOn' : 'settings.sources.combineOff')}
      >
        <Switch
          label={t('settings.sources.combine')}
          checked={combine}
          onChange={(value) => intent('updateSettings', { sources: { combine: value } })}
        />
      </SettingRow>
      <h3 className="st-sub">{t('settings.sources.listTitle')}</h3>
      <ol className="st-srcs">
        {order.map((id, index) => {
          const health = byId.get(id);
          const name = t(`source.${id}`);
          // A source left alone leads nothing: it is just the main one.
          const alone = combined.length === 1 && combined[0] === id;
          const role = alone ? MAIN : sourceRole(health, enabled[id], combine, combined[0]);
          const marker = drop?.id === id && dragged !== id ? (drop.after ? AFTER : BEFORE) : '';
          return (
            <li
              key={id}
              data-source={id}
              className={`st-src${open === id ? ' open' : ''}${enabled[id] ? '' : ' off'}${dragged === id ? ' dragging' : ''}${marker}`}
              draggable
              onDragStart={(event) => {
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                setDragged(id);
              }}
              onDragOver={(event) => {
                if (!dragged) return;
                event.preventDefault();
                const box = event.currentTarget.getBoundingClientRect();
                const after = event.clientY > box.top + box.height / 2;
                if (drop?.id !== id || drop.after !== after) setDrop({ id, after });
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged && dragged !== id) {
                  const rest = order.filter((other) => other !== dragged);
                  reorder(moveSource(order, dragged, rest.indexOf(id) + (drop?.after ? 1 : 0)));
                }
                endDrag();
              }}
              onDragEnd={endDrag}
            >
              <div className="st-src-main">
                <button
                  type="button"
                  className="st-handle"
                  ref={(element) => {
                    if (element) handles.current.set(id, element);
                  }}
                  aria-label={t('settings.sources.move', { name, position: index + 1, total: order.length })}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    const next = index + (event.key === 'ArrowUp' ? -1 : 1);
                    if (next < 0 || next >= order.length) return;
                    refocus.current = id;
                    reorder(moveSource(order, id, next));
                  }}
                >
                  <svg viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
                    {[3, 8, 13].map((y) => (
                      <g key={y}>
                        <circle cx="3" cy={y} r="1.4" />
                        <circle cx="9" cy={y} r="1.4" />
                      </g>
                    ))}
                  </svg>
                </button>
                <span className="st-ord" aria-hidden="true">
                  {index + 1}
                </span>
                <button
                  type="button"
                  className="st-sname"
                  aria-expanded={open === id}
                  aria-controls={open === id ? `${detailId}-${id}` : undefined}
                  onClick={() => setOpen(open === id ? null : id)}
                >
                  <b>
                    {name}
                    <span className={`st-role${role === 'lead' || role === 'main' ? ' main' : ''}`}>
                      {t(`settings.sources.role.${role}`)}
                    </span>
                  </b>
                  <span>{t(`settings.sources.url.${id}`)}</span>
                </button>
                <HealthWord health={health} />
                <HealthStrip state={state} id={id} />
                <span className="st-games">
                  {typeof health?.games === 'number'
                    ? GAMES.format(health.games)
                    : t('settings.sources.noGames')}
                  <small>{t('settings.sources.games', { tier: t(`tier.${state.filters.tier}`) })}</small>
                </span>
                <Switch
                  label={t('settings.sources.use', { name })}
                  checked={enabled[id]}
                  onChange={(value) => {
                    const next = { ...enabled, [id]: value };
                    sendEnabled(next, { sources: { enabled: next } });
                  }}
                />
              </div>
              <div data-slot="health-detail">
                {open === id && (
                  <SourceHealthDetail id={`${detailId}-${id}`} state={state} source={id} main={main} />
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="st-note-text">{t('settings.sources.note')}</p>
    </>
  );
}

function HealthWord({ health }: { health: Health | undefined }) {
  const { t } = useTranslation();
  const { now } = useEnv();
  const status = health?.status ?? null;
  const age = dataAge(health?.lastSuccessAt ?? null, now());
  const when =
    age.kind === 'none'
      ? null
      : age.kind === 'justNow'
        ? t('settings.sources.ago.justNow')
        : t(`settings.sources.ago.${age.kind}`, { count: age.count });
  return (
    <span className="st-health">
      <span>
        <i className={`st-dot ${status ? DOT[status] : 'off'}`} aria-hidden="true" />
        {t(`settings.sources.health.${status ?? 'checking'}`)}
      </span>
      <small>{when ? t('settings.sources.lastSuccess', { when }) : t('settings.sources.noSuccess')}</small>
    </span>
  );
}

function HealthStrip({ state, id }: { state: AppState; id: SourceId }) {
  const { t } = useTranslation();
  const history = state.sourceDetails?.[id]?.history;
  if (!history) return <span className="st-hist empty" aria-hidden="true" />;
  const count = (status: string) => history.filter((day) => day === status).length;
  const label = t('settings.sources.history', {
    good: count('ok'),
    warning: count('warning'),
    broken: count('broken'),
  });
  return (
    <span className="st-histwrap">
      <span className="st-hist" role="img" aria-label={label} title={label}>
        {history.map((day, index) => (
          <i key={index} className={day ?? 'none'} />
        ))}
      </span>
      <span className="st-hcap" aria-hidden="true">
        <span>{t('settings.sources.historyFrom')}</span>
        <span>{t('settings.sources.historyTo')}</span>
      </span>
    </span>
  );
}
