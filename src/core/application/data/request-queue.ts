/** How requests to the sources are made: a limit per source, a timeout and one retry (M6). */
import { isSourceFailure } from '../ports';
import type { SourceId } from '../../domain/types';

export const MAX_PARALLEL_PER_SOURCE = 4;
export const REQUEST_TIMEOUT_MS = 8_000;
export const RETRY_DELAY_MS = 500;

export class RequestTimeoutError extends Error {
  constructor() {
    super(`No answer in ${REQUEST_TIMEOUT_MS} ms`);
    this.name = 'RequestTimeoutError';
  }
}

export class SourceQueue {
  private readonly running = new Map<SourceId, number>();
  private readonly waiting = new Map<SourceId, (() => void)[]>();

  /** Runs `task` once one of the source's slots is free. */
  async run<T>(source: SourceId, task: () => Promise<T>): Promise<T> {
    const active = this.running.get(source) ?? 0;
    if (active < MAX_PARALLEL_PER_SOURCE) this.running.set(source, active + 1);
    else {
      await new Promise<void>((resolve) => {
        this.waiting.set(source, [...(this.waiting.get(source) ?? []), resolve]);
      });
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.get(source)?.shift();
      // A waiting task takes over the slot, so the count does not change.
      if (next) next();
      else this.running.set(source, (this.running.get(source) ?? 1) - 1);
    }
  }
}

/**
 * One request with its timeout, tried again once. A changed format or a block is never retried (D-050);
 * `mayRetry` can also call the retry off.
 */
export async function requestWithRetry<T>(request: () => Promise<T>, mayRetry: () => boolean): Promise<T> {
  try {
    return await withTimeout(request());
  } catch (error) {
    const final = isSourceFailure(error) && error.sourceFailure !== 'unavailable';
    if (final || !mayRetry()) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    if (!mayRetry()) throw error;
    return withTimeout(request());
  }
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RequestTimeoutError()), REQUEST_TIMEOUT_MS);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
