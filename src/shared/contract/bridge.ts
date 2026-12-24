import type { IntentName, IntentPayload, IntentResult } from './intents';
import type { AppState } from './state';

/**
 * What the preload exposes as `window.pickwise` (architecture.md M12), and nothing else.
 */
export interface PickwiseBridge {
  /** Calls `listener` with the current state as soon as it is known, then with every new one. */
  onState(listener: (state: AppState) => void): () => void;
  invoke<K extends IntentName>(name: K, payload: IntentPayload<K>): Promise<IntentResult<K>>;
}
