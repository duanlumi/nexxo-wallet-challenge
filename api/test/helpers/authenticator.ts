// nexxo-fp: 64ffa12f
// Software WebAuthn authenticator for tests: a P-256 key that creates and asserts passkeys without a browser.
// Covers AC-AUTH-06, AC-AUTH-07, AC-AUTH-08 (test helper only; the server tests live elsewhere).
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';

export interface AuthenticatorOverrides {
  origin?: string; // origin written into clientDataJSON (default: authenticator's origin)
  rpId?: string; // RP ID hashed into authenticatorData (default: authenticator's rpId)
  challenge?: string; // base64url; replaces the challenge in clientDataJSON
  counter?: number; // explicit signature counter value for this assertion
  userVerified?: boolean; // UV flag, default true
  corruptSignature?: boolean; // flip a byte of the signature
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

type CborInput = Parameters<typeof isoCBOR.encode>[0];

function sha256(data: Uint8Array): Buffer {
  return createHash('sha256').update(data).digest();
}

function uint32BE(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`signature counter must be an integer from 0 to 4294967295 (got ${value})`);
  }
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

function coseEc2PublicKey(publicKey: KeyObject): Uint8Array {
  const jwk = publicKey.export({ format: 'jwk' });
  if (!jwk.x || !jwk.y) throw new Error('P-256 public key export has no x or y coordinate');
  // COSE labels: kty 1 (2 = EC2), alg 3 (-7 = ES256), crv -1 (1 = P-256), x -2, y -3.
  return isoCBOR.encode(
    new Map<number, CborInput>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x, 'base64url')],
      [-3, Buffer.from(jwk.y, 'base64url')],
    ]),
  );
}

export class SoftwareAuthenticator {
  readonly credentialId: string;
  counter: number;

  private readonly origin: string;
  private readonly rpId: string;
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  private userHandle: string | undefined;

  constructor(opts: { origin: string; rpId: string }) {
    this.origin = opts.origin;
    this.rpId = opts.rpId;
    this.credentialId = randomBytes(32).toString('base64url');
    this.counter = 0;
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey;
    this.userHandle = undefined;
  }

  createCredential(
    options: PublicKeyCredentialCreationOptionsJSON,
    overrides: AuthenticatorOverrides = {},
  ): RegistrationResponseJSON {
    const origin = overrides.origin ?? this.origin;
    const rpId = overrides.rpId ?? this.rpId;
    const challenge = overrides.challenge ?? options.challenge;
    const userVerified = overrides.userVerified ?? true;

    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
    );

    const credentialIdBytes = Buffer.from(this.credentialId, 'base64url');
    const credentialIdLength = Buffer.alloc(2);
    credentialIdLength.writeUInt16BE(credentialIdBytes.length);
    const flags = FLAG_UP | FLAG_AT | (userVerified ? FLAG_UV : 0);
    const authData = Buffer.concat([
      sha256(Buffer.from(rpId)),
      Buffer.from([flags]),
      uint32BE(0),
      Buffer.alloc(16), // AAGUID: all zero for the "none" attestation
      credentialIdLength,
      credentialIdBytes,
      coseEc2PublicKey(this.publicKey),
    ]);

    const attestationObject = isoCBOR.encode(
      new Map<string | number, CborInput>([
        ['fmt', 'none'],
        ['attStmt', new Map<string | number, CborInput>()],
        ['authData', authData],
      ]),
    );

    this.userHandle = options.user.id;

    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: clientDataJSON.toString('base64url'),
        attestationObject: Buffer.from(attestationObject).toString('base64url'),
        transports: ['internal'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  getAssertion(
    options: PublicKeyCredentialRequestOptionsJSON,
    overrides: AuthenticatorOverrides = {},
  ): AuthenticationResponseJSON {
    const origin = overrides.origin ?? this.origin;
    const rpId = overrides.rpId ?? this.rpId;
    const challenge = overrides.challenge ?? options.challenge;
    const userVerified = overrides.userVerified ?? true;

    this.counter = overrides.counter ?? this.counter + 1;

    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
    );
    const flags = FLAG_UP | (userVerified ? FLAG_UV : 0);
    const authenticatorData = Buffer.concat([
      sha256(Buffer.from(rpId)),
      Buffer.from([flags]),
      uint32BE(this.counter),
    ]);

    const signature = Buffer.from(
      sign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), this.privateKey),
    );
    if (overrides.corruptSignature) {
      signature[signature.length - 1] = (signature[signature.length - 1] ?? 0) ^ 0xff;
    }

    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: clientDataJSON.toString('base64url'),
        authenticatorData: authenticatorData.toString('base64url'),
        signature: signature.toString('base64url'),
        userHandle: this.userHandle,
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }
}
