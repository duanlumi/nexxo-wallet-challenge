// nexxo-fp: ddc9e947
// Typed fetch client for the API under /api (AC-WEB-01, AC-WEB-02, AC-WEB-04, AC-WEB-05, AC-AUTH-06..10).
// Every method throws ApiError when the server answers with an error, and NetworkError when no answer came back.
import type { ApiClient, HistoryPage, Me, TopupResult, TransferResult } from './types.ts';

const GENERIC_MESSAGE = 'Something went wrong. Try again.';

/** The server answered with an error status. `message` is the server's plain-words message. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** fetch rejected: the request never got an HTTP answer. */
export class NetworkError extends Error {
  constructor() {
    super('Could not reach the server. Check your connection and try again.');
    this.name = 'NetworkError';
  }
}

interface RequestOptions {
  body?: unknown;
  idempotencyKey?: string;
}

async function toApiError(res: Response): Promise<ApiError> {
  let code = 'http_error';
  let message = GENERIC_MESSAGE;
  try {
    const parsed: unknown = JSON.parse(await res.text());
    if (typeof parsed === 'object' && parsed !== null) {
      const body = parsed as Record<string, unknown>;
      if (typeof body.error === 'string' && body.error !== '') code = body.error;
      if (typeof body.message === 'string' && body.message !== '') message = body.message;
    }
  } catch {
    // Not JSON (a proxy page, an empty body): keep the generic code and message.
  }
  return new ApiError(res.status, code, message);
}

function createRequester(fetchImpl: typeof fetch) {
  return async function request(method: 'GET' | 'POST', path: string, opts: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = {};
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    if (opts.idempotencyKey !== undefined) headers['Idempotency-Key'] = opts.idempotencyKey;

    let res: Response;
    try {
      res = await fetchImpl(`/api${path}`, { method, headers, body, credentials: 'same-origin' });
    } catch {
      throw new NetworkError();
    }
    if (!res.ok) throw await toApiError(res);
    return res;
  };
}

/** Creates the API client. The fetch implementation is injectable so tests can use a fake. */
export function createApiClient(fetchImpl: typeof fetch = (...args) => fetch(...args)): ApiClient {
  const request = createRequester(fetchImpl);

  return {
    async me(): Promise<Me> {
      return (await request('GET', '/me')).json() as Promise<Me>;
    },

    async signUpOptions(handle: string): Promise<unknown> {
      return (await request('POST', '/auth/sign-up/options', { body: { handle } })).json();
    },

    async signUpVerify(response): Promise<Me> {
      return (await request('POST', '/auth/sign-up/verify', { body: { response } })).json() as Promise<Me>;
    },

    async signInOptions(): Promise<unknown> {
      return (await request('POST', '/auth/sign-in/options')).json();
    },

    async signInVerify(response): Promise<Me> {
      return (await request('POST', '/auth/sign-in/verify', { body: { response } })).json() as Promise<Me>;
    },

    async signOut(): Promise<void> {
      await request('POST', '/auth/sign-out');
    },

    async history(opts = {}): Promise<HistoryPage> {
      const params = new URLSearchParams();
      if (opts.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts.before !== undefined) params.set('before', opts.before);
      const query = params.toString();
      const path = query === '' ? '/history' : `/history?${query}`;
      return (await request('GET', path)).json() as Promise<HistoryPage>;
    },

    async topup(amountCents: string, idempotencyKey: string): Promise<TopupResult> {
      const res = await request('POST', '/topups', { body: { amount: amountCents }, idempotencyKey });
      return res.json() as Promise<TopupResult>;
    },

    async transfer(to: string, amountCents: string, idempotencyKey: string): Promise<TransferResult> {
      const res = await request('POST', '/transfers', { body: { to, amount: amountCents }, idempotencyKey });
      return res.json() as Promise<TransferResult>;
    },
  };
}

/** Plain words for the UI. Never shows a raw status code or stack. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 && err.code === 'authentication_failed') return 'Passkey sign-in failed. Try again.';
    if (err.status === 429) return 'Too many attempts. Wait a few minutes and try again.';
    if (err.status === 409 && err.code === 'handle_taken') return 'That handle is already taken.';
    if (err.status >= 500) return 'Something went wrong on our side. Try again.';
    return err.message !== '' ? err.message : GENERIC_MESSAGE;
  }
  if (err instanceof NetworkError) return err.message;
  return GENERIC_MESSAGE;
}
