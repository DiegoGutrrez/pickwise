import type { IntentHandler, Logger, StatePublisher } from '../../core/application/ports';
import { CHANNELS, parseIntent, type AppState } from '../../shared/contract';

/** The parts of Electron's `ipcMain` the bridge uses, so it is testable without Electron. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcInvokeEventLike, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface IpcInvokeEventLike {
  senderFrame: { url: string } | null;
}

export interface WebContentsLike {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

export interface IntentBridgeOptions {
  ipcMain: IpcMainLike;
  handler: IntentHandler;
  /** The last published state, for a renderer that has just loaded. */
  currentState: () => AppState | null;
  /** Only our own renderer may send intents. */
  isTrustedSender: (url: string) => boolean;
  logger: Logger;
}

/**
 * The IPC bridge (architecture.md M12): validates every intent against the contract's zod schemas and
 * forwards the valid ones to the handler. An invalid intent is rejected and never reaches the app.
 * Returns a function that removes the handlers.
 */
export function registerIntentBridge(options: IntentBridgeOptions): () => void {
  const { ipcMain, handler, logger } = options;

  const assertTrusted = (event: IpcInvokeEventLike): void => {
    const url = event.senderFrame?.url ?? '';
    if (!options.isTrustedSender(url)) {
      logger.warn('ipc', 'rejected a message from an unknown sender', { url: url.slice(0, 200) });
      throw new Error('Untrusted sender');
    }
  };

  ipcMain.handle(CHANNELS.stateGet, (event) => {
    assertTrusted(event);
    return options.currentState();
  });

  ipcMain.handle(CHANNELS.intent, async (event, name, payload) => {
    assertTrusted(event);
    const validation = parseIntent(name, payload);
    if (!validation.ok) {
      logger.warn('ipc', 'rejected an intent', {
        name: typeof name === 'string' ? name.slice(0, 80) : typeof name,
        error: validation.error,
        issues: validation.issues,
      });
      throw new Error(`${validation.error}: ${validation.issues.join('; ')}`);
    }
    const { intent } = validation;
    logger.debug('ipc', 'intent', { name: intent.name });
    return handler.handle(intent.name, intent.payload as never);
  });

  return () => {
    ipcMain.removeHandler(CHANNELS.intent);
    ipcMain.removeHandler(CHANNELS.stateGet);
  };
}

/** Sends every state to the windows and remembers the last one. Throttling is the app service's job. */
export function createIpcStatePublisher(
  targets: () => readonly (WebContentsLike | undefined)[],
): StatePublisher & {
  current(): AppState | null;
} {
  let last: AppState | null = null;
  return {
    publish(state) {
      last = state;
      for (const contents of targets()) {
        if (contents && !contents.isDestroyed()) contents.send(CHANNELS.state, state);
      }
    },
    current: () => last,
  };
}
