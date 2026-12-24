/** Static game data could not be loaded from any place: Data Dragon, the cache or the game client. */
export class StaticDataError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StaticDataError';
  }
}
