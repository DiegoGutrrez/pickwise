/**
 * Preload (architecture.md M12): exposes exactly `window.pickwise = { onState, invoke }` through the
 * context bridge. Sandboxed, so it imports only `electron` and the contract's channel names.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS } from '../shared/contract/channels';
import type { AppState, PickwiseBridge } from '../shared/contract';

let latest: AppState | null = null;
const listeners = new Set<(state: AppState) => void>();

function deliver(state: AppState): void {
  latest = state;
  for (const listener of listeners) listener(state);
}

ipcRenderer.on(CHANNELS.state, (_event, state: AppState) => deliver(state));

// The renderer may load after main published its first state: ask for it once.
void ipcRenderer.invoke(CHANNELS.stateGet).then((state: AppState | null) => {
  if (state && latest === null) deliver(state);
});

const bridge: PickwiseBridge = {
  onState(listener) {
    listeners.add(listener);
    if (latest) listener(latest);
    return () => {
      listeners.delete(listener);
    };
  },
  invoke: (name, payload) => ipcRenderer.invoke(CHANNELS.intent, name, payload),
};

contextBridge.exposeInMainWorld('pickwise', bridge);
