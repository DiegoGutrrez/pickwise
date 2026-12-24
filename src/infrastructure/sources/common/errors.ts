import type { SourceFailure, SourceFailureKind } from '../../../core/application/ports';
import type { QueryKind, SourceId } from '../../../core/domain/types';

/**
 * Typed source errors (architecture.md M5). The application recognises them through `isSourceFailure`
 * (ports.ts) and turns them into health records (D-022); it never imports these classes.
 */
export abstract class SourceError extends Error implements SourceFailure {
  abstract readonly sourceFailure: SourceFailureKind;

  protected constructor(
    readonly source: SourceId,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The response does not match the expected schema: the source changed its format. */
export class SourceFormatError extends SourceError {
  readonly sourceFailure = 'format';

  constructor(
    source: SourceId,
    message: string,
    /** The response's structural fingerprint (`fingerprint.ts`). */
    readonly fingerprint: string | undefined,
    /** zod issues or other details, short. */
    readonly issues: string[] = [],
    options?: { cause?: unknown },
  ) {
    super(source, message, options);
  }
}

/** The source could not be reached or failed: network error, timeout or a 5xx. Retried later. */
export class SourceUnavailableError extends SourceError {
  readonly sourceFailure = 'unavailable';

  constructor(
    source: SourceId,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(source, message, options);
  }
}

/**
 * The source refuses us: 401, 403, 429 or a challenge page. The source is disabled until the user turns
 * it back on; it is never worked around (D-007, D-050).
 */
export class SourceBlockedError extends SourceError {
  readonly sourceFailure = 'blocked';

  constructor(
    source: SourceId,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(source, message, options);
  }
}

/**
 * Thrown before any request when a source cannot answer a query (M5). Not a source failure: the caller should
 * have checked the capabilities.
 */
export class UnsupportedQueryError extends Error {
  constructor(
    readonly source: SourceId,
    readonly kind: QueryKind,
    readonly reason: string,
  ) {
    super(`${source} cannot answer ${kind}: ${reason}`);
    this.name = 'UnsupportedQueryError';
  }
}
