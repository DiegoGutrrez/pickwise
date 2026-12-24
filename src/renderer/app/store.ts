import { create } from 'zustand';
import type { AppState, PickwiseBridge } from '../../shared/contract';

interface AppStore {
  /** A mirror of main's `AppState`; null until the first one arrives. */
  state: AppState | null;
  setState(state: AppState): void;
}

/** The renderer holds a mirror of `AppState` and nothing else from main (architecture.md section 1). */
export const useAppStore = create<AppStore>()((set) => ({
  state: null,
  setState: (state) => set({ state }),
}));

/** Subscribes the store to the bridge; returns the unsubscribe function. */
export function connectStore(bridge: PickwiseBridge): () => void {
  return bridge.onState((state) => useAppStore.getState().setState(state));
}
