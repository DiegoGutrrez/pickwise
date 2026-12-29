import { BrowserWindow, screen, type Session } from 'electron';
import type { Logger, SettingsRepo } from '../../core/application/ports';
import { stepInterfaceSize } from '../../core/domain/settings';
import type { InterfaceSize, WindowPlacement } from '../../core/domain/types';
import { MIN_WINDOW_SIZE, planPlacement } from './placement';
import { zoomStepForInput } from './zoom-keys';

export interface MainWindowOptions {
  preloadPath: string;
  /** The Vite dev server in development; null in production. */
  rendererUrl: string | null;
  /** The built `index.html`, used when there is no dev server. */
  rendererFile: string;
  settings: SettingsRepo;
  logger: Logger;
  /** Shown in the window title. */
  appVersion: string;
  devTools: boolean;
  /** The window and taskbar icon in development; the installed app takes it from its .exe. */
  iconFile?: string;
  /** Called after the interface size changed from a keyboard shortcut, so the state can be republished. */
  onInterfaceSizeChanged?: (size: InterfaceSize) => void;
}

export interface MainWindow {
  window: BrowserWindow;
  /** Applies an interface size as Electron's zoom factor (D-056). */
  applyInterfaceSize(size: InterfaceSize): void;
}

/** Background of the Quiet language (D-039), so the window never flashes white while loading. */
const BACKGROUND = '#24282E';
const SAVE_PLACEMENT_DELAY_MS = 500;
/** The window shows once its page is drawn; if that never happens, it shows anyway (D-146). */
const SHOW_ANYWAY_MS = 5000;

/**
 * The single window (architecture.md M12): placement, security defaults and the interface size.
 */
export async function createMainWindow(options: MainWindowOptions): Promise<MainWindow> {
  const { settings, logger } = options;
  const initial = await settings.get();
  let interfaceSize = initial.window.interfaceSize;

  const plan = planPlacement(
    screen.getAllDisplays(),
    screen.getPrimaryDisplay().id,
    initial.window.placement,
  );
  const window = new BrowserWindow({
    ...plan.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    title: `Pickwise ${options.appVersion}`,
    ...(options.iconFile ? { icon: options.iconFile } : {}),
    backgroundColor: BACKGROUND,
    autoHideMenuBar: true,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: options.devTools,
    },
  });
  if (plan.maximized) window.maximize();
  window.once('ready-to-show', () => window.show());
  const showAnyway = setTimeout(() => {
    if (window.isDestroyed() || window.isVisible()) return;
    logger.warn('window', 'the page is not drawn yet: showing the window anyway');
    window.show();
  }, SHOW_ANYWAY_MS);
  // Once shown it may be hidden on purpose, behind the update window (D-164).
  window.once('show', () => clearTimeout(showAnyway));
  window.once('closed', () => clearTimeout(showAnyway));
  window.webContents.on('render-process-gone', (_event, { reason, exitCode }) =>
    logger.error('window', 'the page process ended', { reason, exitCode }),
  );

  // The `<title>` of index.html would replace the window's title, which carries the version.
  window.on('page-title-updated', (event) => event.preventDefault());

  const { webContents } = window;
  const applyInterfaceSize = (size: InterfaceSize): void => {
    interfaceSize = size;
    webContents.setZoomFactor(size / 100);
  };
  webContents.on('did-finish-load', () => {
    applyInterfaceSize(interfaceSize);
    void webContents.setVisualZoomLevelLimits(1, 1); // no pinch zoom: the interface size is the only zoom
  });

  webContents.on('before-input-event', (event, input) => {
    if (options.devTools && input.type === 'keyDown' && input.key === 'F12') {
      webContents.toggleDevTools();
      return;
    }
    const step = zoomStepForInput(input);
    if (!step) return;
    event.preventDefault();
    const next = stepInterfaceSize(interfaceSize, step);
    if (next === interfaceSize) return;
    applyInterfaceSize(next);
    settings
      .update({ window: { interfaceSize: next } })
      .then(() => options.onInterfaceSizeChanged?.(next))
      .catch((error: unknown) => logger.error('window', 'could not save the interface size', String(error)));
  });

  denyNavigation(window, options.rendererUrl, logger);
  trackPlacement(window, settings, logger);

  if (options.rendererUrl) await window.loadURL(options.rendererUrl);
  else await window.loadFile(options.rendererFile);

  return { window, applyInterfaceSize };
}

/** No new windows, no navigation away from the app, no webviews (Electron security checklist). */
function denyNavigation(window: BrowserWindow, rendererUrl: string | null, logger: Logger): void {
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    logger.warn('window', 'blocked a new window', { url: url.slice(0, 200) });
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    const allowed = rendererUrl ? url.startsWith(rendererUrl) : url.startsWith('file://');
    if (!allowed) {
      event.preventDefault();
      logger.warn('window', 'blocked a navigation', { url: url.slice(0, 200) });
    }
  });
  webContents.on('will-attach-webview', (event) => event.preventDefault());
}

/** Saves the display and bounds, so the next start opens where the window was (M12). */
function trackPlacement(window: BrowserWindow, settings: SettingsRepo, logger: Logger): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = (): void => {
    if (window.isDestroyed() || window.isMinimized()) return;
    const bounds = window.getNormalBounds();
    const placement: WindowPlacement = {
      displayId: screen.getDisplayMatching(bounds).id,
      bounds,
      maximized: window.isMaximized(),
    };
    settings
      .update({ window: { placement } })
      .catch((error: unknown) => logger.error('window', 'could not save the placement', String(error)));
  };
  const saveSoon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_PLACEMENT_DELAY_MS);
  };
  for (const event of ['moved', 'resized', 'maximize', 'unmaximize'] as const) {
    window.on(event as 'moved', saveSoon);
  }
  window.on('close', () => {
    clearTimeout(timer);
    save();
  });
}

/** Denies every permission request (camera, notifications, geolocation…): Pickwise needs none. */
export function hardenSession(session: Session): void {
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
}
