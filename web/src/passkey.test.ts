// nexxo-fp: 956d0d67
import { WebAuthnError } from '@simplewebauthn/browser';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/browser';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from './api.ts';
import { describePasskeyError, signInWithPasskey, signUpWithPasskey, type Ceremonies } from './passkey.ts';
import type { ApiClient, Me } from './types.ts';

const ME: Me = { handle: 'alice_01', accountId: 'acc-1' };
const REG = { id: 'cred-1', type: 'public-key' } as unknown as RegistrationResponseJSON;
const AUTH = { id: 'cred-1', type: 'public-key' } as unknown as AuthenticationResponseJSON;
const CREATE_OPTIONS = { challenge: 'create-challenge', user: { name: 'alice_01' } };
const REQUEST_OPTIONS = { challenge: 'request-challenge' };

/** An ApiClient whose every method is a recording fake; each test overrides what it needs. */
function fakeApi(overrides: Partial<ApiClient> = {}) {
  const api: ApiClient = {
    me: vi.fn(async () => ME),
    signUpOptions: vi.fn(async () => CREATE_OPTIONS),
    signUpVerify: vi.fn(async () => ME),
    signInOptions: vi.fn(async () => REQUEST_OPTIONS),
    signInVerify: vi.fn(async () => ME),
    signOut: vi.fn(async () => undefined),
    history: vi.fn(async () => ({ balance: '0', entries: [], nextBefore: null })),
    topup: vi.fn(async () => ({ entryId: 'e', amount: '0' })),
    transfer: vi.fn(async () => ({ entryId: 'e', to: 'bob_02', amount: '0' })),
    ...overrides,
  };
  return api;
}

function fakeCeremonies(overrides: Partial<Ceremonies> = {}) {
  const ceremonies: Ceremonies = {
    register: vi.fn(async () => REG),
    authenticate: vi.fn(async () => AUTH),
    ...overrides,
  };
  return ceremonies;
}

describe('AC-AUTH-06, AC-AUTH-09: sign-up with a passkey', () => {
  it('AC-AUTH-06: asks for options for the handle, registers the passkey, then verifies it and returns the user', async () => {
    const api = fakeApi();
    const ceremonies = fakeCeremonies();

    await expect(signUpWithPasskey(api, 'alice_01', ceremonies)).resolves.toEqual(ME);

    expect(api.signUpOptions).toHaveBeenCalledWith('alice_01');
    expect(ceremonies.register).toHaveBeenCalledWith(CREATE_OPTIONS);
    expect(api.signUpVerify).toHaveBeenCalledWith(REG);
  });

  it('AC-AUTH-09: runs the steps in order: options, then register, then verify', async () => {
    const order: string[] = [];
    const api = fakeApi({
      signUpOptions: vi.fn(async () => {
        order.push('options');
        return CREATE_OPTIONS;
      }),
      signUpVerify: vi.fn(async () => {
        order.push('verify');
        return ME;
      }),
    });
    const ceremonies = fakeCeremonies({
      register: vi.fn(async () => {
        order.push('register');
        return REG;
      }),
    });

    await signUpWithPasskey(api, 'alice_01', ceremonies);

    expect(order).toEqual(['options', 'register', 'verify']);
  });

  it('AC-AUTH-06: a cancelled passkey prompt rejects and sign-up/verify is never called', async () => {
    const cancelled = new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError');
    const api = fakeApi();
    const ceremonies = fakeCeremonies({ register: vi.fn(async () => Promise.reject(cancelled)) });

    await expect(signUpWithPasskey(api, 'alice_01', ceremonies)).rejects.toBe(cancelled);

    expect(api.signUpVerify).not.toHaveBeenCalled();
  });

  it('AC-AUTH-06: a handle already taken (409) stops before the passkey prompt', async () => {
    const taken = new ApiError(409, 'handle_taken', 'That handle is already taken.');
    const api = fakeApi({ signUpOptions: vi.fn(async () => Promise.reject(taken)) });
    const ceremonies = fakeCeremonies();

    await expect(signUpWithPasskey(api, 'alice_01', ceremonies)).rejects.toBe(taken);

    expect(ceremonies.register).not.toHaveBeenCalled();
    expect(api.signUpVerify).not.toHaveBeenCalled();
  });

  it('AC-AUTH-06: a failed verification (401) rejects and returns no user', async () => {
    const failed = new ApiError(401, 'authentication_failed', 'Passkey verification failed');
    const api = fakeApi({ signUpVerify: vi.fn(async () => Promise.reject(failed)) });
    const ceremonies = fakeCeremonies();

    await expect(signUpWithPasskey(api, 'alice_01', ceremonies)).rejects.toBe(failed);
  });

  it('AC-AUTH-06: a network failure during verify rejects with NetworkError', async () => {
    const offline = new NetworkError();
    const api = fakeApi({ signUpVerify: vi.fn(async () => Promise.reject(offline)) });

    await expect(signUpWithPasskey(api, 'alice_01', fakeCeremonies())).rejects.toBe(offline);
  });
});

describe('AC-AUTH-07: sign-in with a discoverable passkey', () => {
  it('AC-AUTH-07: asks for options with no handle, authenticates, then verifies and returns the user', async () => {
    const api = fakeApi();
    const ceremonies = fakeCeremonies();

    await expect(signInWithPasskey(api, ceremonies)).resolves.toEqual(ME);

    expect(api.signInOptions).toHaveBeenCalledTimes(1);
    expect(api.signInOptions).toHaveBeenCalledWith();
    expect(ceremonies.authenticate).toHaveBeenCalledWith(REQUEST_OPTIONS);
    expect(api.signInVerify).toHaveBeenCalledWith(AUTH);
  });

  it('AC-AUTH-07: a cancelled sign-in prompt rejects and sign-in/verify is never called', async () => {
    const cancelled = new WebAuthnError({
      message: 'The request was aborted',
      code: 'ERROR_CEREMONY_ABORTED',
      cause: new DOMException('aborted', 'NotAllowedError'),
      name: 'NotAllowedError',
    });
    const api = fakeApi();
    const ceremonies = fakeCeremonies({ authenticate: vi.fn(async () => Promise.reject(cancelled)) });

    await expect(signInWithPasskey(api, ceremonies)).rejects.toBe(cancelled);

    expect(api.signInVerify).not.toHaveBeenCalled();
  });

  it('AC-AUTH-07: a rejected sign-in (401, no session created) rejects with the ApiError', async () => {
    const rejected = new ApiError(401, 'authentication_failed', 'Passkey verification failed');
    const api = fakeApi({ signInVerify: vi.fn(async () => Promise.reject(rejected)) });

    await expect(signInWithPasskey(api, fakeCeremonies())).rejects.toBe(rejected);
  });

  it('AC-AUTH-07: a rate-limited sign-in (429) rejects with the ApiError', async () => {
    const limited = new ApiError(429, 'rate_limited', 'Too many sign-in attempts');
    const api = fakeApi({ signInOptions: vi.fn(async () => Promise.reject(limited)) });
    const ceremonies = fakeCeremonies();

    await expect(signInWithPasskey(api, ceremonies)).rejects.toBe(limited);
    expect(ceremonies.authenticate).not.toHaveBeenCalled();
  });
});

describe('AC-WEB-01: passkey errors in plain words', () => {
  it('AC-WEB-01: an ApiError gets the API mapping (429)', () => {
    expect(describePasskeyError(new ApiError(429, 'rate_limited', 'Too many sign-in attempts'))).toBe(
      'Too many attempts. Wait a few minutes and try again.',
    );
  });

  it('AC-WEB-01: an ApiError 401 authentication_failed gets the passkey sign-in message', () => {
    expect(describePasskeyError(new ApiError(401, 'authentication_failed', 'Passkey verification failed'))).toBe(
      'Passkey sign-in failed. Try again.',
    );
  });

  it('AC-WEB-01: a NetworkError gets its own message', () => {
    expect(describePasskeyError(new NetworkError())).toBe(
      'Could not reach the server. Check your connection and try again.',
    );
  });

  it('AC-WEB-01: a cancelled prompt (WebAuthnError NotAllowedError) says it was cancelled or timed out', () => {
    const err = new WebAuthnError({
      message: 'The request was aborted',
      code: 'ERROR_CEREMONY_ABORTED',
      cause: new DOMException('aborted', 'NotAllowedError'),
      name: 'NotAllowedError',
    });
    expect(describePasskeyError(err)).toBe('The passkey prompt was cancelled or timed out. Try again.');
  });

  it('AC-WEB-01: a cancelled prompt (DOMException NotAllowedError) says it was cancelled or timed out', () => {
    expect(describePasskeyError(new DOMException('nope', 'NotAllowedError'))).toBe(
      'The passkey prompt was cancelled or timed out. Try again.',
    );
  });

  it('AC-WEB-01: a passkey already on this device (InvalidStateError) tells the user to sign in', () => {
    expect(describePasskeyError(new DOMException('exists', 'InvalidStateError'))).toBe(
      'This device already has a passkey for this site. Try signing in instead.',
    );
    const wrapped = new WebAuthnError({
      message: 'exists',
      code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
      cause: new DOMException('exists', 'InvalidStateError'),
      name: 'InvalidStateError',
    });
    expect(describePasskeyError(wrapped)).toBe(
      'This device already has a passkey for this site. Try signing in instead.',
    );
  });

  it('AC-WEB-01: a browser without passkey support says so (library message)', () => {
    expect(describePasskeyError(new Error('WebAuthn is not supported in this browser'))).toBe(
      'This browser does not support passkeys.',
    );
  });

  it('AC-WEB-01: a NotSupportedError says the browser does not support passkeys', () => {
    expect(describePasskeyError(new DOMException('no', 'NotSupportedError'))).toBe(
      'This browser does not support passkeys.',
    );
  });

  it('AC-WEB-01: anything else gets the generic message', () => {
    expect(describePasskeyError(new Error('boom'))).toBe('Something went wrong. Try again.');
    expect(describePasskeyError(new DOMException('x', 'SecurityError'))).toBe('Something went wrong. Try again.');
    expect(describePasskeyError(null)).toBe('Something went wrong. Try again.');
  });
});
