<!-- nexxo-fp: 8e9bc388 -->
# 0003 · Sign-in with passkeys

- Status: Accepted
- Date: 2026-12-17

## Context

Decision D-2 in the README. The test requires authentication, asks for simple sign-in without weaker security, safe
storage of credentials, secrets and sessions, and an explanation of the cryptography and trade-offs.

## Decision

- Sign-in method: passkeys (WebAuthn) only, with discoverable credentials and user verification required, through
  `@simplewebauthn/server` 14.2.1 and `@simplewebauthn/browser` 14.2.0 (MIT, checked on the npm registry
  2026-12-17).
- Sign-up: the user picks a unique handle; the browser creates a passkey for it. The server stores the credential ID,
  the public key, the signature counter and the transports. No password or shared secret exists.
- Sign-in: one tap, no handle typed. The server issues a random challenge of 32 bytes, stores it server-side,
  accepts it once within 5 minutes, and verifies the signature, the origin and the RP ID before it creates a session.
- Sessions: as AC-AUTH-03 (256-bit random token, only its SHA-256 stored, `HttpOnly; Secure; SameSite=Lax` cookie,
  revoked on sign-out).

Cryptography, for the README: the passkey's private key never leaves the user's authenticator. Each sign-in signs a
fresh server challenge (usually ECDSA P-256 or Ed25519); the server checks it against the stored public key. A
stolen database holds public keys and session hashes only, so it cannot sign anyone in. The origin check makes a
look-alike site's signature useless, which stops phishing. The session token is random, so a plain SHA-256 is enough
to make the stored value useless to a thief; no slow hash is needed.

## Consequences

- No password storage, reuse or phishing to defend against; nothing secret to leak from the database.
- A reviewer needs a browser and device with passkey support (current Chrome, Safari, Edge, Firefox with a platform
  authenticator or a password manager). Stated in the README.
- No account recovery: a user who loses every device with the passkey loses the account. Listed under "with more
  time" (second passkey, recovery codes or email recovery).

## Alternatives

- Passkey plus a password fallback (Argon2id): sure to work on every reviewer device, but twice the auth code and
  twice the attack surface.
- Password only (Argon2id): fastest to build, but leaves phishing and password reuse in place.
- Magic links or one-time codes: need an email or SMS provider and its secret in production, and the inbox becomes
  the key.
