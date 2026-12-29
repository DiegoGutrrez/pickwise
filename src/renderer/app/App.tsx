import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PickwiseBridge } from '../../shared/contract';
import { OverlayProvider } from '../components/overlays';
import { PatchNotice } from '../components/PatchNotice';
import { UpdateNotice } from '../components/UpdateNotice';
import { Shell } from '../components/Shell';
import type { Step } from '../components/Steps';
import type { StaticBundle, AppState } from '../../shared/contract';
import { BuildView } from '../views/build/BuildView';
import { IdleView } from '../views/idle/IdleView';
import { InGameView } from '../views/in-game/InGameView';
import { ChampSelectView } from '../views/champ-select/ChampSelectView';
import { SettingsView } from '../views/settings/SettingsView';
import { appAssets, EnvProvider } from './environment';
import { useObjectiveSounds } from './objective-sounds';
import { useAppStore } from './store';

type ChampSelectMode = 'picks' | 'build';

/** The app: the state from main, the static bundle for its patch, and the screen. */
export function App({ bridge }: { bridge: PickwiseBridge }) {
  const state = useAppStore((store): AppState | null => store.state);
  const bundle = useStaticBundle(bridge, state?.filters.patch ?? null);
  useObjectiveSounds(state);
  return (
    <EnvProvider env={{ bridge, bundle, assets: appAssets, now: Date.now }}>
      <Screen state={state} />
    </EnvProvider>
  );
}

/** Asks main for names and icons once per patch (M4, M12); null until they arrive or when it fails. */
function useStaticBundle(bridge: PickwiseBridge, patch: string | null): StaticBundle | null {
  const [bundle, setBundle] = useState<{ patch: string | null; value: StaticBundle } | null>(null);
  useEffect(() => {
    let live = true;
    bridge
      .invoke('getStaticBundle', { locale: 'en_US' })
      .then((value) => {
        if (live) setBundle({ patch, value });
      })
      .catch((error: unknown) => console.warn('No static bundle yet', error));
    return () => {
      live = false;
    };
  }, [bridge, patch]);
  return bundle?.value ?? null;
}

/**
 * The window: shell and view, chosen by phase (ui-window.md). Champ select shows the lists until I lock
 * in, then the build view; the *Picks* and *Build* steps of the header switch between them (D-052, D-124).
 * Settings is its own view; *Back* or the live step returns to the view it came from.
 */
export function Screen({
  state,
  initialSettings = false,
}: {
  state: AppState | null;
  /** Open on the settings view. */
  initialSettings?: boolean;
}) {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(initialSettings);
  const lockKey = state?.build ? `${state.build.championId}` : null;
  const [modeChoice, setModeChoice] = useState<{ key: string | null; mode: ChampSelectMode } | null>(null);
  // A new lock opens the build view on its own; the user's choice holds until the next lock.
  const mode: ChampSelectMode =
    modeChoice && modeChoice.key === lockKey ? modeChoice.mode : lockKey ? 'build' : 'picks';

  if (!state) {
    return <main className="grid h-full place-items-center text-muted">{t('app.loading')}</main>;
  }

  const champSelect = state.phase === 'champSelect' ? (state.champSelect ?? null) : null;
  const build = champSelect?.locked ? (state.build ?? null) : null;
  const showBuild = build !== null && mode === 'build';
  const inGame = state.phase === 'inGame' ? (state.inGame ?? null) : null;

  const step: Step = champSelect ? (showBuild ? 'build' : 'picks') : inGame ? 'game' : 'home';
  const openStep = (next: Step) => {
    setSettingsOpen(false);
    if (next === 'picks' || next === 'build') setModeChoice({ key: lockKey, mode: next });
  };

  let body: React.ReactNode;
  if (settingsOpen) body = <SettingsView state={state} onBack={() => setSettingsOpen(false)} />;
  else if (champSelect && showBuild) body = <BuildView state={state} view={build} />;
  else if (champSelect) body = <ChampSelectView state={state} view={champSelect} />;
  else if (inGame) body = <InGameView state={state} view={inGame} />;
  else body = <IdleView state={state} />;

  return (
    <OverlayProvider>
      <div className="window" data-badges={state.settings.display.badgeStyle}>
        {/* One grid row: the header, and the notices when there are. */}
        <div>
          <Shell
            state={state}
            loading={
              Boolean(
                champSelect && !showBuild && (champSelect.loading.counters || champSelect.loading.duos),
              ) || Boolean(showBuild && build?.loading)
            }
            step={step}
            reachable={build ? ['picks', 'build'] : [step]}
            onStep={openStep}
            settingsOpen={settingsOpen}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <UpdateNotice update={state.update} />
          <PatchNotice patch={state.patchNotice ?? null} />
        </div>
        {body}
      </div>
    </OverlayProvider>
  );
}
