import type { PickwiseBridge } from '../../shared/contract';

declare global {
  interface Window {
    /** Exposed by the preload (architecture.md M12). */
    pickwise: PickwiseBridge;
  }
}
