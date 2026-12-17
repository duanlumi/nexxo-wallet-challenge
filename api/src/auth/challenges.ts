// nexxo-fp: 1975bc2a
// Single-use WebAuthn challenges (AC-AUTH-07): 32 random bytes, stored server-side, valid for 5 minutes, deleted
// on first use whether or not the rest of the ceremony succeeds. Challenges are never logged.
import { randomBytes } from 'node:crypto';
import type pg from 'pg';

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export type ChallengePurpose = 'register' | 'sign-in';

export interface IssuedChallenge {
  /** Raw bytes, handed to the WebAuthn library; the library encodes it as base64url for the browser. */
  bytes: Uint8Array<ArrayBuffer>;
  /** base64url form, the primary key in the table. */
  value: string;
}

export interface ConsumedChallenge {
  handle: string | null;
  userId: string | null;
}

export async function issueChallenge(
  pool: pg.Pool,
  purpose: ChallengePurpose,
  signUp?: { handle: string; userId: string },
): Promise<IssuedChallenge> {
  const bytes = randomBytes(32);
  const value = bytes.toString('base64url');
  // Housekeeping: expired rows are useless, drop them as new ones arrive.
  await pool.query('DELETE FROM auth_challenges WHERE expires_at < now()');
  await pool.query(
    'INSERT INTO auth_challenges (challenge, purpose, handle, user_id, expires_at) VALUES ($1, $2, $3, $4, $5)',
    [value, purpose, signUp?.handle ?? null, signUp?.userId ?? null, new Date(Date.now() + CHALLENGE_TTL_MS)],
  );
  return { bytes: Uint8Array.from(bytes), value };
}

/**
 * Atomically deletes the challenge and returns it when it exists for this purpose and is not expired; returns null
 * for an unknown, reused, expired or wrong-purpose challenge.
 */
export async function consumeChallenge(
  pool: pg.Pool,
  value: string,
  purpose: ChallengePurpose,
): Promise<ConsumedChallenge | null> {
  const res = await pool.query<{ handle: string | null; user_id: string | null; valid: boolean }>(
    `DELETE FROM auth_challenges WHERE challenge = $1 AND purpose = $2
     RETURNING handle, user_id, expires_at > now() AS valid`,
    [value, purpose],
  );
  const row = res.rows[0];
  if (!row || !row.valid) return null;
  return { handle: row.handle, userId: row.user_id };
}
