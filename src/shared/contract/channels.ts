/**
 * IPC channel names (architecture.md M12). Kept free of imports so the sandboxed preload can bundle it alone.
 */
export const CHANNELS = {
  /** main → renderer: the whole `AppState`, published at most every 100 ms (section 5). */
  state: 'pickwise:state',
  /** renderer → main (invoke): the current `AppState`, for a renderer that has just loaded. */
  stateGet: 'pickwise:state:get',
  /** renderer → main (invoke): one intent, `{ name, payload }`, validated by main before it is handled. */
  intent: 'pickwise:intent',
} as const;
