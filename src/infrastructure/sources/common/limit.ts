/** Runs `task` once one of the slots is free. */
export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * At most `max` tasks running at once; the rest wait and start in the order they arrived. A task must not
 * call its own limiter, or it could wait for itself forever.
 */
export function createLimiter(max: number): Limiter {
  let active = 0;
  const waiting: (() => void)[] = [];

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active < max) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      // A waiting task takes over the slot, so the count does not change.
      if (next) next();
      else active -= 1;
    }
  };
}

/**
 * The limiter for the requests of one query, over the source's shared slots: after one of them fails, those
 * still waiting are not sent. `dropsTheRest` tells apart a failure the query will recover from.
 */
export function limiterForOneQuery(
  slots: Limiter,
  dropsTheRest: (error: unknown) => boolean = () => true,
): Limiter {
  let failed: { error: unknown } | null = null;
  return (task) =>
    slots(async () => {
      if (failed) throw failed.error;
      try {
        return await task();
      } catch (error) {
        if (dropsTheRest(error)) failed ??= { error };
        throw error;
      }
    });
}
