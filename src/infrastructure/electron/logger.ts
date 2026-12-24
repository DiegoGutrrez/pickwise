import log from 'electron-log/main';
import type { LogData, Logger } from '../../core/application/ports';

/**
 * The `Logger` port on electron-log (architecture.md section 2): files in `%APPDATA%/Pickwise/logs`.
 * Callers must never pass Riot IDs or PUUIDs (section 10).
 */
export function createElectronLogger(options: { level: 'debug' | 'info' }): Logger {
  log.initialize();
  log.transports.file.level = options.level;
  log.transports.console.level = options.level;
  log.transports.file.maxSize = 5 * 1024 * 1024;

  const write =
    (level: 'debug' | 'info' | 'warn' | 'error') =>
    (scope: string, message: string, data?: LogData): void => {
      if (data === undefined) log[level](`[${scope}] ${message}`);
      else log[level](`[${scope}] ${message}`, data);
    };

  return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
}
