// nexxo-fp: b71dc9eb
import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError, createApiClient, describeError } from './api.ts';

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: string | undefined;
  credentials: RequestCredentials | undefined;
}

/** A fake fetch: records every call and answers with whatever the responder returns. */
function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const i = init ?? {};
    calls.push({
      url: String(input),
      method: i.method ?? 'GET',
      headers: new Headers(i.headers),
      body: i.body === undefined ? undefined : String(i.body),
      credentials: i.credentials,
    });
    return respond(String(input), i);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const ME = { handle: 'alice_01', accountId: 'acc-1' };

describe('AC-WEB-02: GET /me and sign-out', () => {
  it('AC-WEB-02: me() sends GET /api/me with same-origin credentials, no body and no Content-Type', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(200, ME));
    const api = createApiClient(fetchImpl);

    await expect(api.me()).resolves.toEqual(ME);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/me');
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.credentials).toBe('same-origin');
    expect(calls[0]!.body).toBeUndefined();
    expect(calls[0]!.headers.has('Content-Type')).toBe(false);
  });

  it('AC-WEB-02: signOut() sends POST /api/auth/sign-out and resolves on a 204 with no body', async () => {
    const { fetchImpl, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const api = createApiClient(fetchImpl);

    await expect(api.signOut()).resolves.toBeUndefined();

    expect(calls[0]!.url).toBe('/api/auth/sign-out');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.credentials).toBe('same-origin');
    expect(calls[0]!.body).toBeUndefined();
  });
});

describe('AC-AUTH-06, AC-AUTH-07, AC-AUTH-09: passkey calls', () => {
  it('AC-AUTH-06: signUpOptions() posts {handle} as JSON and returns the creation options', async () => {
    const options = { challenge: 'abc', user: { name: 'alice_01' } };
    const { fetchImpl, calls } = fakeFetch(() => json(200, options));
    const api = createApiClient(fetchImpl);

    await expect(api.signUpOptions('alice_01')).resolves.toEqual(options);

    expect(calls[0]!.url).toBe('/api/auth/sign-up/options');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ handle: 'alice_01' });
  });

  it('AC-AUTH-09: signUpVerify() posts {response} as JSON and returns the new user', async () => {
    const response = { id: 'cred-1', type: 'public-key' } as never;
    const { fetchImpl, calls } = fakeFetch(() => json(201, ME));
    const api = createApiClient(fetchImpl);

    await expect(api.signUpVerify(response)).resolves.toEqual(ME);

    expect(calls[0]!.url).toBe('/api/auth/sign-up/verify');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ response });
  });

  it('AC-AUTH-07: signInOptions() posts with no body and sends no Content-Type', async () => {
    const options = { challenge: 'xyz' };
    const { fetchImpl, calls } = fakeFetch(() => json(200, options));
    const api = createApiClient(fetchImpl);

    await expect(api.signInOptions()).resolves.toEqual(options);

    expect(calls[0]!.url).toBe('/api/auth/sign-in/options');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.body).toBeUndefined();
    expect(calls[0]!.headers.has('Content-Type')).toBe(false);
  });

  it('AC-AUTH-07: signInVerify() posts {response} as JSON and returns the user', async () => {
    const response = { id: 'cred-1', type: 'public-key' } as never;
    const { fetchImpl, calls } = fakeFetch(() => json(200, ME));
    const api = createApiClient(fetchImpl);

    await expect(api.signInVerify(response)).resolves.toEqual(ME);

    expect(calls[0]!.url).toBe('/api/auth/sign-in/verify');
    expect(calls[0]!.method).toBe('POST');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ response });
  });
});

describe('AC-WEB-04: money writes', () => {
  it('AC-WEB-04: topup() sends the Idempotency-Key as given and the amount as a digit string', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(201, { entryId: 'e-1', amount: '1050' }));
    const api = createApiClient(fetchImpl);

    await expect(api.topup('1050', 'key-abc.123')).resolves.toEqual({ entryId: 'e-1', amount: '1050' });

    expect(calls[0]!.url).toBe('/api/topups');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.credentials).toBe('same-origin');
    expect(calls[0]!.headers.get('Idempotency-Key')).toBe('key-abc.123');
    expect(calls[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(calls[0]!.body).toBe('{"amount":"1050"}');
  });

  it('AC-WEB-04: transfer() sends to, amount as a digit string and the Idempotency-Key as given', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(201, { entryId: 'e-2', to: 'bob_02', amount: '250' }));
    const api = createApiClient(fetchImpl);

    await expect(api.transfer('bob_02', '250', 'key-xyz')).resolves.toEqual({
      entryId: 'e-2',
      to: 'bob_02',
      amount: '250',
    });

    expect(calls[0]!.url).toBe('/api/transfers');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.get('Idempotency-Key')).toBe('key-xyz');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ to: 'bob_02', amount: '250' });
    expect(typeof JSON.parse(calls[0]!.body!).amount).toBe('string');
  });
});

describe('AC-WEB-05: history query', () => {
  const PAGE = { balance: '0', entries: [], nextBefore: null };

  it('AC-WEB-05: history() with no options sends GET /api/history with no query string', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(200, PAGE));
    const api = createApiClient(fetchImpl);

    await expect(api.history()).resolves.toEqual(PAGE);

    expect(calls[0]!.url).toBe('/api/history');
    expect(calls[0]!.method).toBe('GET');
  });

  it('AC-WEB-05: history({limit, before}) sends both as query parameters', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(200, PAGE));
    const api = createApiClient(fetchImpl);

    await api.history({ limit: 20, before: 'entry-42' });

    expect(calls[0]!.url).toBe('/api/history?limit=20&before=entry-42');
  });

  it('AC-WEB-05: history({before}) sends only before', async () => {
    const { fetchImpl, calls } = fakeFetch(() => json(200, PAGE));
    const api = createApiClient(fetchImpl);

    await api.history({ before: '7' });

    expect(calls[0]!.url).toBe('/api/history?before=7');
  });
});

describe('AC-WEB-01: error answers become ApiError', () => {
  it.each([
    [401, 'authentication_failed', 'Passkey verification failed'],
    [409, 'handle_taken', 'That handle is already taken.'],
    [422, 'invalid_input', 'handle must be 3 to 30 characters'],
    [429, 'rate_limited', 'Too many sign-in attempts'],
    [500, 'internal_error', 'Internal error'],
  ])('AC-WEB-01: HTTP %i with {error, message} becomes ApiError(status, code, message)', async (status, code, message) => {
    const { fetchImpl } = fakeFetch(() => json(status, { error: code, message }));
    const api = createApiClient(fetchImpl);

    const err = await api.me().then(
      () => null,
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(NetworkError);
    const apiErr = err as ApiError;
    expect(apiErr.status).toBe(status);
    expect(apiErr.code).toBe(code);
    expect(apiErr.message).toBe(message);
  });

  it('AC-WEB-01: a non-JSON error body (HTML from a proxy) becomes a generic ApiError', async () => {
    const { fetchImpl } = fakeFetch(
      () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    );
    const api = createApiClient(fetchImpl);

    const err = await api.history().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).code).toBe('http_error');
    expect((err as ApiError).message).toBe('Something went wrong. Try again.');
  });

  it('AC-WEB-01: an empty error body becomes a generic ApiError', async () => {
    const { fetchImpl } = fakeFetch(() => new Response('', { status: 503 }));
    const api = createApiClient(fetchImpl);

    const err = await api.signOut().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
    expect((err as ApiError).code).toBe('http_error');
  });

  it('AC-WEB-01: a JSON error body without error or message fields becomes a generic ApiError', async () => {
    const { fetchImpl } = fakeFetch(() => json(400, { nope: true }));
    const api = createApiClient(fetchImpl);

    const err = await api.me().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(400);
    expect((err as ApiError).code).toBe('http_error');
    expect((err as ApiError).message).toBe('Something went wrong. Try again.');
  });

  it('AC-WEB-01: a fetch rejection (no HTTP answer) becomes NetworkError with the plain-words message', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const api = createApiClient(fetchImpl);

    const err = await api.transfer('bob_02', '250', 'key-1').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NetworkError);
    expect(err).not.toBeInstanceOf(ApiError);
    expect((err as NetworkError).message).toBe('Could not reach the server. Check your connection and try again.');
  });
});

describe('AC-WEB-01: describeError gives plain words', () => {
  it('AC-WEB-01: 401 authentication_failed becomes the passkey sign-in message', () => {
    expect(describeError(new ApiError(401, 'authentication_failed', 'Passkey verification failed'))).toBe(
      'Passkey sign-in failed. Try again.',
    );
  });

  it('AC-WEB-01: 429 becomes the wait message whatever the server said', () => {
    expect(describeError(new ApiError(429, 'rate_limited', 'Too many sign-in attempts'))).toBe(
      'Too many attempts. Wait a few minutes and try again.',
    );
  });

  it('AC-WEB-01: 409 handle_taken becomes the taken message', () => {
    expect(describeError(new ApiError(409, 'handle_taken', 'x'))).toBe('That handle is already taken.');
  });

  it('AC-WEB-01: other 409 keeps the server message', () => {
    expect(describeError(new ApiError(409, 'idempotency_conflict', 'Key reused with another request'))).toBe(
      'Key reused with another request',
    );
  });

  it.each([500, 502, 503])('AC-WEB-01: HTTP %i becomes the server-side message', (status) => {
    expect(describeError(new ApiError(status, 'internal_error', 'Internal error'))).toBe(
      'Something went wrong on our side. Try again.',
    );
  });

  it('AC-WEB-01: 422 keeps the server message in plain words', () => {
    expect(describeError(new ApiError(422, 'insufficient_funds', 'Not enough money in your account'))).toBe(
      'Not enough money in your account',
    );
  });

  it('AC-WEB-01: an ApiError with an empty message falls back to the generic message', () => {
    expect(describeError(new ApiError(422, 'invalid_input', ''))).toBe('Something went wrong. Try again.');
  });

  it('AC-WEB-01: NetworkError gives its own message', () => {
    expect(describeError(new NetworkError())).toBe('Could not reach the server. Check your connection and try again.');
  });

  it('AC-WEB-01: anything else gives the generic message', () => {
    expect(describeError(new Error('boom'))).toBe('Something went wrong. Try again.');
    expect(describeError('plain string')).toBe('Something went wrong. Try again.');
    expect(describeError(undefined)).toBe('Something went wrong. Try again.');
  });
});
