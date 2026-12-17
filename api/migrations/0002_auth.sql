-- nexxo-fp: 2c7c0a9b
-- Authentication: users, passkey credentials, single-use challenges, sessions, sign-in failure counters
-- (AC-AUTH-03, AC-AUTH-04, AC-AUTH-06..09). Also adds the foreign key the ledger migration left open.

CREATE TABLE users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- AC-AUTH-06: 3 to 30 characters of a-z, 0-9, _ ; unique.
  handle     text NOT NULL CONSTRAINT users_handle_unique UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,30}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE accounts ADD CONSTRAINT accounts_owner_fk FOREIGN KEY (owner_id) REFERENCES users (id);

-- AC-AUTH-06: only public material is stored: credential ID, public key, signature counter, transports.
CREATE TABLE passkey_credentials (
  credential_id text PRIMARY KEY, -- base64url
  user_id       uuid NOT NULL REFERENCES users (id),
  public_key    bytea NOT NULL,   -- COSE-encoded public key
  counter       bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports    text[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX passkey_credentials_user_idx ON passkey_credentials (user_id);

-- AC-AUTH-07: server-stored challenge, consumed (deleted) on first use, valid for 5 minutes.
CREATE TABLE auth_challenges (
  challenge  text PRIMARY KEY, -- base64url of 32 random bytes
  purpose    text NOT NULL CHECK (purpose IN ('register', 'sign-in')),
  -- Sign-up only: the handle and user ID the challenge was issued for.
  handle     text,
  user_id    uuid,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'register' AND handle IS NOT NULL AND user_id IS NOT NULL)
      OR (purpose = 'sign-in' AND handle IS NULL AND user_id IS NULL))
);
CREATE INDEX auth_challenges_expires_idx ON auth_challenges (expires_at);

-- AC-AUTH-03: only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  user_id    uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- AC-AUTH-04: failed sign-ins per credential, counted in a sliding window.
CREATE TABLE signin_failures (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  credential_id text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signin_failures_credential_idx ON signin_failures (credential_id, created_at);
