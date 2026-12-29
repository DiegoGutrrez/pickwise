import type { AppUpdaterPort, Logger } from '../../core/application/ports';
import type { AppUpdate, UpdateCheck } from '../../core/domain/types';

const SCOPE = 'updater';
export const UPDATE_CHECK_MS = 60 * 60 * 1000;
/** After a check that failed, for example with no internet yet. */
export const UPDATE_RETRY_MS = 5 * 60 * 1000;
/** The installer closes Pickwise once its window shows (D-164); if it never does, Pickwise closes itself. */
export const QUIT_ANYWAY_MS = 20 * 1000;
/**
 * Starting the installer stops this process for as long as the antivirus reads it (9 s, measured), so the window
 * needs a moment before to say *Installing*.
 */
export const INSTALL_DELAY_MS = 400;

/** What Pickwise uses of electron-updater's `autoUpdater`, so this is testable without Electron. */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  requestHeaders: Record<string, string | string[] | number | undefined> | null;
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<{ updateInfo: { version: string } } | null>;
  downloadUpdate(): Promise<unknown>;
  /** Starts the installer; false when it could not. It ignores every call after the first one. */
  install(isSilent: boolean, isForceRunAfter: boolean): boolean;
  /** What makes it ignore them. */
  quitAndInstallCalled: boolean;
}

export interface AppUpdaterOptions {
  autoUpdater: AutoUpdaterLike;
  userAgent: string;
  logger: Logger;
  /** Gets the update window ready for the installer; false when there is none for it to close. */
  handOver: () => boolean;
  quit: () => void;
}

/**
 * New versions from the GitHub releases of the public repository (D-136), whose address electron-builder
 * leaves next to the installed app. Nothing is downloaded until the user asks, and electron-updater checks
 * the file against the hash published in the release. It does nothing in development.
 */
export function createAppUpdater(options: AppUpdaterOptions): AppUpdaterPort & {
  /** The installer is on its way: nothing is left to do but close. */
  installing(): boolean;
  start(): void;
  stop(): void;
} {
  const { autoUpdater, userAgent, logger } = options;
  let installTimer: ReturnType<typeof setTimeout> | undefined;
  let quitTimer: ReturnType<typeof setTimeout> | undefined;
  let installing = false;
  let update: AppUpdate | null = null;
  let lastCheck: UpdateCheck | null = null;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const set = (next: AppUpdate): void => {
    if (next.version === update?.version && next.step === update.step && next.percent === update.percent) {
      return;
    }
    update = next;
    tell();
  };
  const setCheck = (next: UpdateCheck): void => {
    lastCheck = next;
    tell();
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true; // downloaded, but closed before the restart
  autoUpdater.logger = null;
  autoUpdater.requestHeaders = { 'User-Agent': userAgent };
  autoUpdater.on('update-available', ({ version }) => {
    logger.info(SCOPE, 'new version', { version });
    set({ version, step: 'available', percent: 0 });
  });
  autoUpdater.on('download-progress', ({ percent }) => {
    if (update?.step === 'downloading') set({ ...update, percent: Math.floor(percent) });
  });
  const installFailed = (): void => {
    clearTimeout(quitTimer);
    installing = false;
    autoUpdater.quitAndInstallCalled = false; // so it can be tried again
    if (update) set({ ...update, step: 'failed', percent: 0 });
  };
  // Every failure also rejects the call that caused it, except one while installing.
  autoUpdater.on('error', (error) => {
    logger.warn(SCOPE, 'electron-updater failed', { error: firstLine(error) });
    if (update?.step === 'ready') installFailed();
  });

  /** Looks for a version, and leaves the next look ready: soon if this one failed. */
  const check = async (): Promise<void> => {
    if (lastCheck === 'checking') return;
    clearTimeout(timer);
    // Once the user has said yes there is nothing to look for.
    if (update?.step !== 'downloading' && update?.step !== 'ready') {
      setCheck('checking');
      try {
        const result = await autoUpdater.checkForUpdates();
        logger.info(SCOPE, 'looked for a new version', { latest: result?.updateInfo.version ?? null });
        setCheck('done');
      } catch {
        setCheck('failed'); // offline, for example; the 'error' event has logged it
      }
    }
    if (!running) return;
    const wait = lastCheck === 'failed' ? UPDATE_RETRY_MS : UPDATE_CHECK_MS;
    timer = setTimeout(() => void check(), wait);
  };

  return {
    current: () => update,
    lastCheck: () => lastCheck,
    check,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async download() {
      if (!update || update.step === 'downloading' || update.step === 'ready') return;
      const { version } = update;
      set({ version, step: 'downloading', percent: 0 });
      try {
        await autoUpdater.downloadUpdate();
        set({ version, step: 'ready', percent: 100 });
      } catch {
        set({ version, step: 'failed', percent: 0 });
      }
    },
    installing: () => installing,
    restart() {
      if (installing) return;
      installing = true;
      installTimer = setTimeout(() => {
        const closesUs = options.handOver();
        if (!autoUpdater.install(true, true)) {
          if (update?.step === 'ready') installFailed();
        } else if (closesUs) quitTimer = setTimeout(options.quit, QUIT_ANYWAY_MS);
        else options.quit();
      }, INSTALL_DELAY_MS);
    },
    start() {
      running = true;
      void check();
    },
    stop() {
      running = false;
      clearTimeout(timer);
      clearTimeout(installTimer);
      clearTimeout(quitTimer);
    },
  };
}

/** electron-updater puts whole answers and stack traces in its messages. */
const firstLine = (error: Error): string => (error.message.split('\n')[0] ?? '').slice(0, 300);
