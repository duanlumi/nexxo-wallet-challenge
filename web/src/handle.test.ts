// nexxo-fp: af01d869
// AC-WEB-01 and AC-AUTH-06: handles are lower-cased as typed and checked before sending.
import { describe, expect, it } from 'vitest';
import { normaliseHandle, validateHandle } from './handle.ts';

describe('normaliseHandle', () => {
  it('AC-WEB-01: lower-cases the handle as typed', () => {
    expect(normaliseHandle('Alice_01')).toBe('alice_01');
  });

  it('AC-WEB-01: does not trim whitespace', () => {
    expect(normaliseHandle(' Bob ')).toBe(' bob ');
  });
});

describe('validateHandle', () => {
  it('AC-AUTH-06: accepts a-z, 0-9 and underscore from 3 to 30 characters', () => {
    expect(validateHandle('abc')).toBeNull();
    expect(validateHandle('user_42')).toBeNull();
    expect(validateHandle('a'.repeat(30))).toBeNull();
  });

  it('AC-AUTH-06: refuses a handle shorter than 3 characters', () => {
    expect(validateHandle('')).toBe('Handles need at least 3 characters');
    expect(validateHandle('ab')).toBe('Handles need at least 3 characters');
  });

  it('AC-AUTH-06: refuses a handle longer than 30 characters', () => {
    expect(validateHandle('a'.repeat(31))).toBe('Handles can be at most 30 characters');
  });

  it('AC-AUTH-06: refuses characters outside a-z, 0-9 and underscore', () => {
    const message = 'Handles use only lower-case letters a-z, digits 0-9 and underscore';
    expect(validateHandle('Alice')).toBe(message);
    expect(validateHandle('bob-smith')).toBe(message);
    expect(validateHandle('no spaces')).toBe(message);
    expect(validateHandle('dot.name')).toBe(message);
    expect(validateHandle('cafeé')).toBe(message);
  });

  it('AC-WEB-01: reports a too-short handle before bad characters', () => {
    expect(validateHandle('a!')).toBe('Handles need at least 3 characters');
  });
});
