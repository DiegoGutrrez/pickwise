/** Thrown by every client port while there is no connection to the League client (the UI shows "client not running"). */
export class LcuNotConnectedError extends Error {
  constructor() {
    super('League client not connected');
    this.name = 'LcuNotConnectedError';
  }
}

/** The client answered with an error status. `path` has no personal data; the body is never kept. */
export class LcuRequestError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
  ) {
    super(`${method} ${path} answered ${status}`);
    this.name = 'LcuRequestError';
  }
}

/** The client's JSON did not match the schema: it probably changed in a patch. */
export class LcuFormatError extends Error {
  constructor(
    readonly what: string,
    readonly issues: string[],
  ) {
    super(`Unexpected League client response for ${what}: ${issues.join('; ')}`);
    this.name = 'LcuFormatError';
  }
}
