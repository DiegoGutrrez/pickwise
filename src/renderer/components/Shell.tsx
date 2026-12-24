import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEnv, useIntent } from '../app/environment';
import { HeaderSources } from '../views/settings/health/HeaderSources';
import { dataAge, formatList } from '../lib/format';
import type { Tier, AppState } from '../../shared/contract';
import { GearIcon } from './icons';
import { Logo } from './Logo';
import { anchorBelow, Menu, type MenuAnchor } from './overlays';
import { Steps, type Step } from './Steps';

const TIER_OPTIONS: Tier[] = [
  'MASTER_PLUS',
  'DIAMOND_PLUS',
  'EMERALD_PLUS',
  'PLATINUM_PLUS',
  'GOLD',
  'SILVER',
  'BRONZE',
  'ALL',
];
const REGION_OPTIONS = ['WORLD', 'EUW', 'EUNE', 'NA', 'KR'] as const;
const ROW_PRESETS = [6, 10, 15];

/**
 * The header of every view (ui-window.md, shell), darker than the view: the steps of a game on the left,
 * then the filters, the sources with their age, and the settings as one more tab.
 */
export function Shell({
  state,
  loading = false,
  showRows = false,
  step,
  reachable,
  onStep,
  settingsOpen = false,
  onOpenSettings,
}: {
  state: AppState;
  /** The lists are loading: the age label says so (D-048). */
  loading?: boolean;
  /** Rows per list quick buttons, champ select only (D-040). */
  showRows?: boolean;
  /** The step whose view is on screen, or under the settings (D-124). */
  step: Step;
  /** The steps that can be opened: *Picks* and *Build* once I lock in (D-052). */
  reachable: readonly Step[];
  onStep: (step: Step) => void;
  /** The settings view is open: its tab is the open one. */
  settingsOpen?: boolean;
  onOpenSettings: () => void;
}) {
  const { t } = useTranslation();
  const { now } = useEnv();
  const intent = useIntent();
  const { data, settings } = state;

  const sources = data.sources
    .filter((source) => source.enabled && source.role === 'combined')
    .map((source) => t(`source.${source.source}`));
  const age = dataAge(data.oldestFetchedAt, now());
  const ageText = loading
    ? t('shell.age.loading')
    : age.kind === 'none'
      ? t('shell.age.none')
      : age.kind === 'justNow'
        ? t('shell.age.justNow')
        : t(`shell.age.${age.kind}`, { count: age.count });
  const stale = data.stale && !loading;
  const ageLabel = (
    <span className={`age${stale ? ' stale' : ''}`} title={stale ? t('shell.age.staleTitle') : undefined}>
      {ageText}
    </span>
  );

  return (
    <header className="shell">
      <span className="brand">
        <Logo label={t('app.name')} />
      </span>
      <Steps state={state} live={step} reachable={reachable} open={!settingsOpen} onStep={onStep} />
      <div className="s-r">
        {showRows && (
          <span className="inline-flex items-center gap-2">
            <span className="rows-label text-[13px] text-muted" id="rows-label">
              {t('shell.rowsPerList')}
            </span>
            <span className="seg" role="group" aria-labelledby="rows-label">
              {ROW_PRESETS.map((rows) => (
                <button
                  key={rows}
                  type="button"
                  aria-pressed={settings.display.rowsPerList === rows}
                  onClick={() => intent('updateSettings', { display: { rowsPerList: rows } })}
                >
                  {rows}
                </button>
              ))}
            </span>
          </span>
        )}
        <Filters state={state} />
        {/* A source being down is not shown in champ select, where nothing can be done about it (D-047). */}
        {sources.length === 0 || state.phase === 'champSelect' ? (
          <span className="src">
            {sources.length > 0 && <span className="src-names">{formatList(sources)}</span>}
            {ageLabel}
          </span>
        ) : (
          <HeaderSources names={formatList(sources)} age={ageLabel} sources={data.sources} />
        )}
        <button
          type="button"
          className="tab tab-settings"
          aria-label={t('shell.settings')}
          aria-current={settingsOpen ? 'page' : undefined}
          onClick={onOpenSettings}
        >
          <GearIcon />
        </button>
      </div>
    </header>
  );
}

type FilterKey = 'tier' | 'region' | 'patch';

function Filters({ state }: { state: AppState }) {
  const { t } = useTranslation();
  const { assets } = useEnv();
  const intent = useIntent();
  const [open, setOpen] = useState<{ key: FilterKey; anchor: MenuAnchor; button: HTMLElement } | null>(null);
  const { filters } = state;
  const patches = state.availablePatches?.length
    ? state.availablePatches
    : filters.patch
      ? [filters.patch]
      : [];
  const currentPatch = patches[0] ?? null;

  const close = useCallback(
    (refocus: boolean) => {
      if (refocus) open?.button.focus();
      setOpen(null);
    },
    [open],
  );
  const toggle = (key: FilterKey, button: HTMLElement) =>
    setOpen((current) => (current?.key === key ? null : { key, anchor: anchorBelow(button), button }));

  const crest = (tier: Tier) => <img className="crest" src={assets.crest(tier)} alt="" draggable={false} />;
  const chip = (key: FilterKey, label: React.ReactNode, changed: boolean, aria: string) => (
    <button
      type="button"
      className={`chip${changed ? ' changed' : ''}`}
      aria-haspopup="menu"
      aria-expanded={open?.key === key}
      aria-label={aria}
      onClick={(event) => toggle(key, event.currentTarget)}
    >
      {label}
    </button>
  );
  const option = (checked: boolean, onPick: () => void, content: React.ReactNode, tag?: string) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      onClick={() => {
        onPick();
        close(true);
      }}
    >
      {content}
      {tag && <span className="tag">{tag}</span>}
    </button>
  );

  const tierName = (tier: Tier) => t(`tier.${tier}`);
  const regionName = (region: string) => t(`region.${region}` as 'region.WORLD');
  const patchName = (patch: string | null) => (patch ? t('shell.patch', { patch }) : t('shell.patchUnknown'));

  return (
    <div className="s-m">
      {chip(
        'tier',
        <>
          {crest(filters.tier)}
          {tierName(filters.tier)}
        </>,
        filters.tier !== filters.defaults.tier,
        t('filters.tierAria', { value: tierName(filters.tier) }),
      )}
      {chip(
        'region',
        regionName(filters.region),
        filters.region !== filters.defaults.region,
        t('filters.regionAria', { value: regionName(filters.region) }),
      )}
      {chip(
        'patch',
        patchName(filters.patch),
        filters.patch !== null && currentPatch !== null && filters.patch !== currentPatch,
        t('filters.patchAria', { value: patchName(filters.patch) }),
      )}
      {open && (
        <Menu anchor={open.anchor} onClose={close} owner={open.button} label={t(`filters.${open.key}Title`)}>
          <p>{t(`filters.${open.key}Title`)}</p>
          {open.key === 'tier' &&
            TIER_OPTIONS.map((tier) => (
              <span key={tier} className="contents">
                {option(
                  filters.tier === tier,
                  () => intent('setFilters', { tier }),
                  <>
                    {crest(tier)}
                    {tierName(tier)}
                  </>,
                  tier === filters.defaults.tier ? t('filters.default') : undefined,
                )}
              </span>
            ))}
          {open.key === 'region' &&
            REGION_OPTIONS.map((region) => (
              <span key={region} className="contents">
                {option(
                  filters.region === region,
                  () => intent('setFilters', { region }),
                  regionName(region),
                  region === filters.defaults.region ? t('filters.default') : undefined,
                )}
              </span>
            ))}
          {open.key === 'patch' &&
            patches.map((patch, index) => (
              <span key={patch} className="contents">
                {option(
                  filters.patch === patch,
                  () => intent('setFilters', { patch: index === 0 ? null : patch }),
                  patchName(patch),
                  index === 0 ? t('filters.current') : undefined,
                )}
              </span>
            ))}
        </Menu>
      )}
    </div>
  );
}
