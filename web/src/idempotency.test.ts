// nexxo-fp: b064ff15
// AC-WEB-04: one Idempotency-Key per attempt; a network retry of that attempt reuses it.
import { describe, expect, it } from 'vitest';
import { createAttemptTracker } from './idempotency.ts';

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

function sequence(...keys: string[]): () => string {
  let i = 0;
  return () => {
    const key = keys[i];
    i += 1;
    if (key === undefined) throw new Error('test ran out of keys');
    return key;
  };
}

describe('createAttemptTracker', () => {
  it('AC-WEB-04: a retry of the same body while pending reuses the key', () => {
    const tracker = createAttemptTracker(sequence('key-1', 'key-2'));
    const first = tracker.keyFor('{"to":"bob","amount":"1000"}');
    const retry = tracker.keyFor('{"to":"bob","amount":"1000"}');
    expect(first).toBe('key-1');
    expect(retry).toBe('key-1');
  });

  it('AC-WEB-04: a changed body starts a new attempt with a new key', () => {
    const tracker = createAttemptTracker(sequence('key-1', 'key-2'));
    expect(tracker.keyFor('{"amount":"1000"}')).toBe('key-1');
    expect(tracker.keyFor('{"amount":"2000"}')).toBe('key-2');
  });

  it('AC-WEB-04: a changed body replaces the pending attempt', () => {
    const tracker = createAttemptTracker(sequence('key-1', 'key-2', 'key-3'));
    expect(tracker.keyFor('a')).toBe('key-1');
    expect(tracker.keyFor('b')).toBe('key-2');
    expect(tracker.keyFor('b')).toBe('key-2');
    expect(tracker.keyFor('a')).toBe('key-3');
  });

  it('AC-WEB-04: done() clears the pending attempt, so the same body gets a new key', () => {
    const tracker = createAttemptTracker(sequence('key-1', 'key-2'));
    expect(tracker.keyFor('body')).toBe('key-1');
    tracker.done();
    expect(tracker.keyFor('body')).toBe('key-2');
  });

  it('AC-WEB-04: done() with nothing pending is harmless', () => {
    const tracker = createAttemptTracker(sequence('key-1'));
    tracker.done();
    expect(tracker.keyFor('body')).toBe('key-1');
  });

  it('AC-WEB-04: the default generator yields keys that match the API pattern', () => {
    const tracker = createAttemptTracker();
    const key = tracker.keyFor('body');
    expect(key).toMatch(KEY_PATTERN);
    tracker.done();
    expect(tracker.keyFor('body')).not.toBe(key);
  });

  it('AC-WEB-04: refuses a generated key that does not match the API pattern', () => {
    const tracker = createAttemptTracker(() => 'has space');
    expect(() => tracker.keyFor('body')).toThrow(RangeError);
  });

  it('AC-WEB-04: refuses an empty or over-long generated key', () => {
    expect(() => createAttemptTracker(() => '').keyFor('body')).toThrow(RangeError);
    expect(() => createAttemptTracker(() => 'k'.repeat(129)).keyFor('body')).toThrow(RangeError);
  });

  it('AC-WEB-04: accepts a 128-character key and the allowed punctuation', () => {
    expect(createAttemptTracker(() => 'k'.repeat(128)).keyFor('body')).toHaveLength(128);
    expect(createAttemptTracker(() => 'a_b.c:d-e').keyFor('body')).toBe('a_b.c:d-e');
  });
});
