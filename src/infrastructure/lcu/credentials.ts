import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** What it takes to talk to the League client's local API (M1). The password is never logged. */
export interface LcuCredentials {
  port: number;
  password: string;
  /** Where they came from, for the log. */
  source: 'lockfile' | 'process';
}

export const DEFAULT_LOCKFILE = 'C:/Riot Games/League of Legends/lockfile';

/** The lockfile is one line: `name:pid:port:password:protocol`. Returns null for anything else. */
export function parseLockfile(text: string): LcuCredentials | null {
  const parts = text.trim().split(':');
  const port = Number(parts[2]);
  const password = parts[3];
  if (parts.length < 5 || !Number.isInteger(port) || port <= 0 || port > 65535 || !password) return null;
  return { port, password, source: 'lockfile' };
}

/** The `LeagueClientUx.exe` command line carries `--app-port=N` and `--remoting-auth-token=…`. */
export function parseCommandLine(commandLine: string): LcuCredentials | null {
  const port = Number(/--app-port=(\d+)/.exec(commandLine)?.[1]);
  const password = /--remoting-auth-token=([\w-]+)/.exec(commandLine)?.[1];
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !password) return null;
  return { port, password, source: 'process' };
}

export interface CredentialDeps {
  /** Reads a text file; rejects when it does not exist. */
  readFile: (path: string) => Promise<string>;
  /** The command line of `LeagueClientUx.exe`, or null when it is not running. */
  clientCommandLine: () => Promise<string | null>;
}

/**
 * Lockfile first, then the process command line (M1). Never throws: a missing client is `null`, which the
 * connection loop treats as "keep looking".
 */
export async function findCredentials(
  lockfilePath: string | null,
  deps: CredentialDeps = nodeCredentialDeps,
): Promise<LcuCredentials | null> {
  try {
    const fromFile = parseLockfile(await deps.readFile(lockfilePath ?? DEFAULT_LOCKFILE));
    if (fromFile) return fromFile;
  } catch {
    // No lockfile (the client is closed or installed elsewhere): try the process.
  }
  try {
    const commandLine = await deps.clientCommandLine();
    return commandLine ? parseCommandLine(commandLine) : null;
  } catch {
    return null;
  }
}

const POWERSHELL_QUERY =
  '(Get-CimInstance Win32_Process -Filter "name=\'LeagueClientUx.exe\'" | Select-Object -First 1).CommandLine';

export const nodeCredentialDeps: CredentialDeps = {
  readFile: (path) => readFile(path, 'utf8'),
  clientCommandLine: () =>
    new Promise((resolve, reject) => {
      execFile(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_QUERY],
        { timeout: 5000, windowsHide: true },
        (error, stdout) => {
          if (error) reject(new Error(`Could not query the client process: ${error.message}`));
          else resolve(stdout.trim() || null);
        },
      );
    }),
};
