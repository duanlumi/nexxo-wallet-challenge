// nexxo-fp: d9b09ddd
// AC-AUTH-06, AC-AUTH-07, AC-AUTH-08: the software authenticator passes real @simplewebauthn/server ceremonies.
import { describe, expect, it } from 'vitest';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
import { SoftwareAuthenticator, type AuthenticatorOverrides } from './authenticator.ts';

const ORIGIN = 'https://wallet.test';
const RP_ID = 'wallet.test';

async function registerPasskey(auth: SoftwareAuthenticator) {
  const options = await generateRegistrationOptions({
    rpName: 'Nexxo',
    rpID: RP_ID,
    userName: 'alice',
    userID: new TextEncoder().encode('user-1'),
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const response = auth.createCredential(options);
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: options.challenge,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) {
    throw new Error('registration from the software authenticator did not verify');
  }
  return verification.registrationInfo.credential;
}

async function assertion(
  auth: SoftwareAuthenticator,
  credential: WebAuthnCredential,
  overrides?: AuthenticatorOverrides,
) {
  const options = await generateAuthenticationOptions({ rpID: RP_ID, userVerification: 'required' });
  const response = auth.getAssertion(options, overrides);
  return () =>
    verifyAuthenticationResponse({
      response,
      expectedChallenge: options.challenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      credential,
      requireUserVerification: true,
    });
}

describe('SoftwareAuthenticator', () => {
  it('AC-AUTH-06 registration response from the software authenticator verifies with @simplewebauthn/server', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const options = await generateRegistrationOptions({
      rpName: 'Nexxo',
      rpID: RP_ID,
      userName: 'alice',
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const response = auth.createCredential(options);
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: options.challenge,
      expectedOrigin: ORIGIN,
      expectedRPID: RP_ID,
      requireUserVerification: true,
    });
    expect(verification.verified).toBe(true);
    expect(verification.registrationInfo?.credential.id).toBe(auth.credentialId);
    expect(verification.registrationInfo?.userVerified).toBe(true);
    expect(verification.registrationInfo?.credential.counter).toBe(0);
  });

  it('AC-AUTH-07 assertion from the software authenticator verifies with the registered credential', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential);
    const result = await verify();
    expect(result.verified).toBe(true);
    expect(result.authenticationInfo.credentialID).toBe(auth.credentialId);
    expect(result.authenticationInfo.newCounter).toBe(1);
    expect(result.authenticationInfo.userVerified).toBe(true);
  });

  it('AC-AUTH-07 assertion with a different origin than expected is rejected', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential, { origin: 'https://evil.test' });
    await expect(verify()).rejects.toThrow();
  });

  it('AC-AUTH-07 assertion with a different RP ID than expected is rejected', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential, { rpId: 'evil.test' });
    await expect(verify()).rejects.toThrow();
  });

  it('AC-AUTH-07 assertion with a challenge other than the issued one is rejected', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential, {
      challenge: Buffer.from('not-the-issued-challenge-0000000').toString('base64url'),
    });
    await expect(verify()).rejects.toThrow();
  });

  it('AC-AUTH-07 assertion with a corrupted signature does not verify', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential, { corruptSignature: true });
    const outcome = await verify().then(
      (result) => result.verified,
      () => false,
    );
    expect(outcome).toBe(false);
  });

  it('AC-AUTH-07 assertion without user verification is rejected when verification is required', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    const credential = await registerPasskey(auth);
    const verify = await assertion(auth, credential, { userVerified: false });
    await expect(verify()).rejects.toThrow();
  });

  it('AC-AUTH-08 signature counter increases by one per assertion', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    let credential = await registerPasskey(auth);

    const first = await (await assertion(auth, credential))();
    expect(first.verified).toBe(true);
    expect(first.authenticationInfo.newCounter).toBe(1);
    credential = { ...credential, counter: first.authenticationInfo.newCounter };

    const second = await (await assertion(auth, credential))();
    expect(second.verified).toBe(true);
    expect(second.authenticationInfo.newCounter).toBe(2);
  });

  it('AC-AUTH-08 replayed assertion whose counter equals the stored counter is rejected', async () => {
    const auth = new SoftwareAuthenticator({ origin: ORIGIN, rpId: RP_ID });
    let credential = await registerPasskey(auth);

    const first = await (await assertion(auth, credential))();
    expect(first.verified).toBe(true);
    credential = { ...credential, counter: first.authenticationInfo.newCounter };

    const replay = await assertion(auth, credential, { counter: credential.counter });
    await expect(replay()).rejects.toThrow();
  });
});
