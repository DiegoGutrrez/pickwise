import type { AppUpdaterPort, Logger } from '../../core/application/ports';
import type { AppUpdate } from '../../core/domain/types';

const SCOPE = 'updater';
export const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

/** What Pickwise uses of electron-updater's `autoUpdater`, so this is testable without Electron. */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  requestHeaders: Record<string, string | string[] | number | undefined> | null;
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
}

export interface AppUpdaterOptions {
  autoUpdater: AutoUpdaterLike;
  userAgent: string;
  logger: Logger;
}

/**
 * New versions from the GitHub releases of the public repository (D-136), whose address electron-builder
 * leaves next to the installed app. Nothing is downloaded until the user asks, and electron-updater checks
 * the file against the hash published in the release. It does nothing in development.
 */
export function createAppUpdater({ autoUpdater, userAgent, logger }: AppUpdaterOptions): AppUpdaterPort & {
  start(): void;
  stop(): void;
} {
  let update: AppUpdate | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<() => void>();
  const set = (next: AppUpdate): void => {
    if (next.version === update?.version && next.step === update.step && next.percent === update.percent) {
      return;
    }
    update = next;
    for (const listener of listeners) listener();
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
  // Every failure also rejects the call that caused it, except one while installing.
  autoUpdater.on('error', (error) => {
    logger.warn(SCOPE, 'electron-updater failed', { error: firstLine(error) });
    if (update?.step === 'ready') set({ ...update, step: 'failed', percent: 0 });
  });

  const check = (): void => {
    // Once the user has said yes there is nothing to look for.
    if (update?.step === 'downloading' || update?.step === 'ready') return;
    autoUpdater.checkForUpdates().catch(() => undefined); // offline, for example: the next check will do
  };

  return {
    current: () => update,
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
    restart: () => autoUpdater.quitAndInstall(true, true),
    start() {
      check();
      timer = setInterval(check, UPDATE_CHECK_MS);
    },
    stop: () => clearInterval(timer),
  };
}

/** electron-updater puts whole answers and stack traces in its messages. */
const firstLine = (error: Error): string => (error.message.split('\n')[0] ?? '').slice(0, 300);
