import type { Filters } from '../../domain/types';
import type { DataResult } from '../data/data-service';

/** What a slot has to show, with where it came from. */
export interface SlotData<T> {
  data: T[];
  /** The oldest answer among the sources used. */
  fetchedAt: string;
  stale: boolean;
  /** What the first source really applied (Blitz's builds are Platinum+ whatever the filters ask). */
  effective: Filters | null;
}

/**
 * One piece of data on screen (the counters of one enemy, the builds of one champion…). It remembers what it
 * asked for: when the question changes, the old answer is dropped at once and an answer still on its way is
 * ignored when it arrives, so a late result never reaches the wrong panel (architecture.md section 5).
 */
export class DataSlot<T> {
  private ask: string | null = null;
  private fetch: (() => Promise<DataResult<T>>) | null = null;
  /** Grows with every request; only the answer to the newest one counts. */
  private request = 0;
  private current: SlotData<T> | null = null;
  private waiting = false;

  constructor(private readonly onChange: () => void) {}

  get value(): SlotData<T> | null {
    return this.current;
  }

  /** Asked and with nothing to show yet, not even from the cache (D-048). */
  get loading(): boolean {
    return this.waiting && this.current === null;
  }

  /** Shows the answer to `ask`; the same question again does nothing. */
  load(ask: string, fetch: () => Promise<DataResult<T>>): void {
    if (ask === this.ask) return;
    this.ask = ask;
    this.fetch = fetch;
    this.current = null;
    void this.run();
  }

  /** The same question again, keeping what is shown until the answer comes (fresher data arrived). */
  reload(): Promise<void> {
    return this.fetch ? this.run() : Promise.resolve();
  }

  clear(): void {
    this.ask = null;
    this.fetch = null;
    this.current = null;
    this.waiting = false;
    this.request++;
  }

  private async run(): Promise<void> {
    const request = ++this.request;
    this.waiting = true;
    const result = await (this.fetch as () => Promise<DataResult<T>>)().catch(() => null);
    if (request !== this.request) return;
    this.waiting = false;
    if (result?.status === 'ok') {
      this.current = {
        data: result.data,
        fetchedAt: result.fetchedAt,
        stale: result.stale,
        effective: result.sources[0]?.effective ?? null,
      };
    }
    this.onChange();
  }
}
