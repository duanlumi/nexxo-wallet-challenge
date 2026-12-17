// nexxo-fp: db3f6ebb
// Passkey ceremonies for sign-up and sign-in (AC-AUTH-06, AC-AUTH-07, AC-AUTH-09, AC-WEB-01). The API calls go
// through the ApiClient; the browser prompts go through Ceremonies, so tests can inject fakes.
// The verify call is made only after the ceremony returned a response: a cancelled prompt never reaches the server.
import {
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { ApiError, NetworkError, describeError } from './api.ts';
import type { ApiClient, Me } from './types.ts';

/** The browser passkey prompts. */
export interface Ceremonies {
  register(optionsJSON: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
  authenticate(optionsJSON: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON>;
}

/** The real prompts, from @simplewebauthn/browser. */
export const browserCeremonies: Ceremonies = {
  register: (optionsJSON) => startRegistration({ optionsJSON }),
  authenticate: (optionsJSON) => startAuthentication({ optionsJSON }),
};

/** Sign-up: options for the handle, the passkey prompt, then verify. Resolves to the new user. */
export async function signUpWithPasskey(
  api: ApiClient,
  handle: string,
  ceremonies: Ceremonies = browserCeremonies,
): Promise<Me> {
  const options = (await api.signUpOptions(handle)) as PublicKeyCredentialCreationOptionsJSON;
  const response = await ceremonies.register(options);
  return api.signUpVerify(response);
}

/** Sign-in with a discoverable passkey (no handle typed): options, the passkey prompt, then verify. */
export async function signInWithPasskey(api: ApiClient, ceremonies: Ceremonies = browserCeremonies): Promise<Me> {
  const options = (await api.signInOptions()) as PublicKeyCredentialRequestOptionsJSON;
  const response = await ceremonies.authenticate(options);
  return api.signInVerify(response);
}

const CANCELLED = 'The passkey prompt was cancelled or timed out. Try again.';
const ALREADY_REGISTERED = 'This device already has a passkey for this site. Try signing in instead.';
const UNSUPPORTED = 'This browser does not support passkeys.';
// The message @simplewebauthn/browser throws before any prompt when WebAuthn is missing.
const LIBRARY_UNSUPPORTED_MESSAGE = 'WebAuthn is not supported in this browser';

function namedError(err: unknown): { name: string; message: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const { name, message } = err as { name?: unknown; message?: unknown };
  if (typeof name !== 'string') return null;
  return { name, message: typeof message === 'string' ? message : '' };
}

/** Plain words for a failed sign-up or sign-in, from the API or from the passkey prompt. */
export function describePasskeyError(err: unknown): string {
  if (err instanceof ApiError || err instanceof NetworkError) return describeError(err);
  const named = namedError(err);
  if (named !== null && (err instanceof WebAuthnError || err instanceof Error || err instanceof DOMException)) {
    if (named.name === 'NotAllowedError') return CANCELLED;
    if (named.name === 'InvalidStateError') return ALREADY_REGISTERED;
    if (named.name === 'NotSupportedError' || named.message === LIBRARY_UNSUPPORTED_MESSAGE) return UNSUPPORTED;
  }
  return describeError(err);
}
