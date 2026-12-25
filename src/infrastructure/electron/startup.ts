import type { Logger } from '../../core/application/ports';

const SCOPE = 'app';

export interface StartupOptions {
  logger: Logger;
  /** The user closed Pickwise while it was opening, which makes the rest of the start fail too. */
  isQuitting: () => boolean;
  /** Tells the user, and answers once they close the message. */
  tell: (reason: string) => Promise<void>;
  /** Ends the process at once. */
  exit: () => void;
}

/**
 * Runs the start of the app. If it fails, it says why and ends the process (D-146): without a window it
 * would stay open unseen, and since only one Pickwise runs at a time, opening it again would do nothing.
 */
export async function startOrExit(start: () => Promise<void>, options: StartupOptions): Promise<void> {
  try {
    await start();
  } catch (error) {
    if (options.isQuitting()) return;
    options.logger.error(SCOPE, 'could not start', {
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
    try {
      await options.tell(error instanceof Error ? error.message : String(error));
    } finally {
      options.exit();
    }
  }
}

/** Runs every step, whatever happens to the others: a failure while closing must not keep Pickwise open. */
export function runAll(logger: Logger, steps: readonly (() => void)[]): void {
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      logger.error(SCOPE, 'a step of the exit failed', { error: String(error) });
    }
  }
}
