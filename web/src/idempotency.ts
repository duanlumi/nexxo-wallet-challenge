// nexxo-fp: 8e4aec07
// One Idempotency-Key per money-moving attempt (AC-WEB-04). A network retry of the same attempt reuses its key.

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

export interface AttemptTracker {
  /** Returns the key for this body: the pending attempt's key on a retry, otherwise a new key. */
  keyFor(body: string): string;
  /** Ends the pending attempt. Call after a success or a definitive API answer, not after a network failure. */
  done(): void;
}

export function createAttemptTracker(newKey: () => string = () => crypto.randomUUID()): AttemptTracker {
  let pending: { body: string; key: string } | null = null;

  return {
    keyFor(body: string): string {
      if (pending !== null && pending.body === body) return pending.key;
      const key = newKey();
      if (!KEY_PATTERN.test(key)) {
        throw new RangeError('Idempotency keys are 1 to 128 characters of a-z, A-Z, 0-9, _, ., : or -');
      }
      pending = { body, key };
      return key;
    },
    done(): void {
      pending = null;
    },
  };
}
