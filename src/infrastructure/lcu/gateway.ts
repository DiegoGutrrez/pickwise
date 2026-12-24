import type { LcuCredentials } from './credentials';
import { LcuNotConnectedError, LcuRequestError } from './errors';

export interface LcuResponse {
  status: number;
  /** The parsed JSON body, or undefined when the answer had none (204) or was not JSON. */
  body: unknown;
}

/** One HTTPS request to the League client; `node:https` in production, a fake in tests. */
export interface LcuRequester {
  request(credentials: LcuCredentials, method: string, path: string, body?: unknown): Promise<LcuResponse>;
}

/**
 * Where every request to the client goes through: it holds the current credentials (set by the connection
 * loop) and turns "no client" and error statuses into typed errors.
 */
export class LcuGateway {
  private credentials: LcuCredentials | null = null;

  constructor(private readonly requester: LcuRequester) {}

  /** Called by the connection loop: the credentials while connected, null otherwise. */
  setCredentials(credentials: LcuCredentials | null): void {
    this.credentials = credentials;
  }

  get connected(): boolean {
    return this.credentials !== null;
  }

  /** Whether a GET with these credentials succeeds, before they are the current ones. */
  async answers(credentials: LcuCredentials, path: string): Promise<boolean> {
    const { status } = await this.requester.request(credentials, 'GET', path);
    return status >= 200 && status < 300;
  }

  /** The response body of a successful request; throws `LcuNotConnectedError` or `LcuRequestError`. */
  async json(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await this.raw(method, path, body);
    if (response.status < 200 || response.status >= 300)
      throw new LcuRequestError(method, path, response.status);
    return response.body;
  }

  get(path: string): Promise<unknown> {
    return this.json('GET', path);
  }

  /** A GET where 404 is an answer ("nothing there"), for example no champ select running. */
  async getOrNull(path: string): Promise<unknown> {
    const response = await this.raw('GET', path);
    if (response.status === 404) return null;
    if (response.status < 200 || response.status >= 300)
      throw new LcuRequestError('GET', path, response.status);
    return response.body ?? null;
  }

  private raw(method: string, path: string, body?: unknown): Promise<LcuResponse> {
    if (!this.credentials) return Promise.reject(new LcuNotConnectedError());
    return this.requester.request(this.credentials, method, path, body);
  }
}
