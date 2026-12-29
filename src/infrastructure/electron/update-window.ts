import { BrowserWindow, screen } from 'electron';
import type { Logger } from '../../core/application/ports';
import { centredOn } from './placement';

/** The installer looks for this title to take the window's place (`build/installer.nsh`). */
export const UPDATE_WINDOW_TITLE = 'Updating Pickwise';
/** Also in `build/installer.nsh`, which draws the same window while it installs. */
export const UPDATE_WINDOW_SIZE = { width: 420, height: 200 };
const BACKGROUND = '#24282E';

export interface UpdateWindowOptions {
  preloadPath: string;
  rendererUrl: string | null;
  rendererFile: string;
  iconFile?: string;
  devTools: boolean;
  /** Its session is its own, so the interface size of the main window does not reach it. */
  partition: string;
  mainWindow: () => BrowserWindow | null;
  /** The user or the installer closed it. */
  onClosed: () => void;
  logger: Logger;
}

export interface UpdateWindow {
  current(): BrowserWindow | null;
  /** Puts the small window in place of the main one, or the main one back. */
  show(visible: boolean): void;
  /**
   * Tells the installer, through the environment it inherits, where to draw its own. The installer closes this
   * one when its own shows; false when there is none to close.
   */
  handOver(): boolean;
}

/**
 * The small window that shows how the update goes while Pickwise is out of the way (D-164). Pickwise has to be
 * closed while its files are replaced, so from there on the installer draws the same window in the same place.
 */
export function createUpdateWindow(options: UpdateWindowOptions): UpdateWindow {
  let window: BrowserWindow | null = null;

  const open = (): void => {
    const main = options.mainWindow();
    if (!main || main.isDestroyed()) return;
    const display = screen.getDisplayMatching(main.getBounds());
    const opened = new BrowserWindow({
      ...centredOn(display.workArea, UPDATE_WINDOW_SIZE),
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      title: UPDATE_WINDOW_TITLE,
      ...(options.iconFile ? { icon: options.iconFile } : {}),
      backgroundColor: BACKGROUND,
      webPreferences: {
        preload: options.preloadPath,
        partition: options.partition,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
        devTools: options.devTools,
      },
    });
    window = opened;
    opened.on('page-title-updated', (event) => event.preventDefault());
    opened.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    opened.webContents.on('will-navigate', (event) => event.preventDefault());
    // The main window goes only once this one is there, so there is always one on screen.
    opened.once('ready-to-show', () => {
      if (window !== opened) return;
      opened.show();
      if (!main.isDestroyed()) main.hide();
    });
    opened.once('closed', () => {
      if (window !== opened) return; // closed by `show(false)`
      window = null;
      options.onClosed();
    });
    const loaded = options.rendererUrl
      ? opened.loadURL(`${options.rendererUrl}#update`)
      : opened.loadFile(options.rendererFile, { hash: 'update' });
    // Without it the update goes on all the same, told by the card of the main window.
    loaded.catch((error: unknown) => options.logger.error('window', 'no update window', String(error)));
  };

  return {
    current: () => window,
    show(visible) {
      if (visible) {
        if (!window) open();
        return;
      }
      const closing = window;
      window = null;
      const main = options.mainWindow();
      if (main && !main.isDestroyed() && !main.isVisible()) main.show();
      if (closing && !closing.isDestroyed()) closing.close();
    },
    handOver() {
      if (!window || window.isDestroyed()) return false;
      const { x, y, width, height } = screen.dipToScreenRect(window, window.getBounds());
      Object.assign(process.env, {
        PICKWISE_UPDATE_X: String(x),
        PICKWISE_UPDATE_Y: String(y),
        PICKWISE_UPDATE_W: String(width),
        PICKWISE_UPDATE_H: String(height),
      });
      return true;
    },
  };
}
