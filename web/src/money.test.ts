// nexxo-fp: 92a57aa0
// AC-WEB-03: dollar input becomes integer cents by string handling only.
import { describe, expect, it } from 'vitest';
import { formatCents, formatUsd, parseDollars } from './money.ts';

describe('parseDollars', () => {
  it('AC-WEB-03: converts whole and fractional dollars to cents without floating point', () => {
    expect(parseDollars('10')).toEqual({ ok: true, cents: '1000' });
    expect(parseDollars('10.5')).toEqual({ ok: true, cents: '1050' });
    expect(parseDollars('10.50')).toEqual({ ok: true, cents: '1050' });
    expect(parseDollars('0.5')).toEqual({ ok: true, cents: '50' });
    expect(parseDollars('0.05')).toEqual({ ok: true, cents: '5' });
    expect(parseDollars('1000000')).toEqual({ ok: true, cents: '100000000' });
  });

  it('AC-WEB-03: strips leading zeros from the result', () => {
    expect(parseDollars('007.5')).toEqual({ ok: true, cents: '750' });
    expect(parseDollars('000010')).toEqual({ ok: true, cents: '1000' });
    expect(parseDollars('0.50')).toEqual({ ok: true, cents: '50' });
  });

  it('AC-WEB-03: accepts the largest cents value that fits BIGINT', () => {
    expect(parseDollars('92233720368547758.07')).toEqual({ ok: true, cents: '9223372036854775807' });
  });

  it('AC-WEB-03: refuses empty input', () => {
    expect(parseDollars('')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses a leading minus sign', () => {
    expect(parseDollars('-1')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses a leading plus sign', () => {
    expect(parseDollars('+1')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses exponent notation', () => {
    expect(parseDollars('1e2')).toMatchObject({ ok: false });
    expect(parseDollars('1E2')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses thousands separators', () => {
    expect(parseDollars('1,000')).toMatchObject({ ok: false });
    expect(parseDollars('1 000')).toMatchObject({ ok: false });
    expect(parseDollars('1_000')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses more than two decimals', () => {
    expect(parseDollars('1.234')).toMatchObject({ ok: false });
    expect(parseDollars('1.001')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses a trailing decimal point', () => {
    expect(parseDollars('1.')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses a missing integer part', () => {
    expect(parseDollars('.5')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses a second decimal point', () => {
    expect(parseDollars('1.2.3')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses leading and trailing spaces without trimming', () => {
    expect(parseDollars(' 1')).toMatchObject({ ok: false });
    expect(parseDollars('1 ')).toMatchObject({ ok: false });
    expect(parseDollars(' ')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses non-ASCII digits', () => {
    expect(parseDollars('١٠')).toMatchObject({ ok: false }); // Arabic-Indic 10
    expect(parseDollars('１０')).toMatchObject({ ok: false }); // full-width 10
  });

  it('AC-WEB-03: refuses non-numeric text', () => {
    expect(parseDollars('abc')).toMatchObject({ ok: false });
    expect(parseDollars('NaN')).toMatchObject({ ok: false });
    expect(parseDollars('Infinity')).toMatchObject({ ok: false });
  });

  it('AC-WEB-03: refuses zero with the plain-words message', () => {
    expect(parseDollars('0')).toEqual({ ok: false, message: 'Amount must be greater than zero' });
    expect(parseDollars('0.00')).toEqual({ ok: false, message: 'Amount must be greater than zero' });
    expect(parseDollars('000')).toEqual({ ok: false, message: 'Amount must be greater than zero' });
  });

  it('AC-WEB-03: refuses an amount above the BIGINT maximum in cents', () => {
    expect(parseDollars('92233720368547758.08')).toMatchObject({ ok: false });
    expect(parseDollars('99999999999999999999')).toMatchObject({ ok: false });
  });
});

describe('formatCents', () => {
  it('AC-WEB-03: pads to at least three digits so the result always has cents', () => {
    expect(formatCents('5')).toBe('0.05');
    expect(formatCents('0')).toBe('0.00');
    expect(formatCents('100')).toBe('1.00');
    expect(formatCents('1234')).toBe('12.34');
    expect(formatCents('007')).toBe('0.07');
  });

  it('AC-WEB-03: throws RangeError on anything but ASCII digits', () => {
    for (const bad of ['', '-1', '+1', '1.5', ' 1', '1 ', '1e2', '١']) {
      expect(() => formatCents(bad)).toThrow(RangeError);
    }
  });
});

describe('formatUsd', () => {
  it('AC-WEB-03: adds a dollar sign and thousands separators by string handling', () => {
    expect(formatUsd('123450')).toBe('$1,234.50');
    expect(formatUsd('100000000')).toBe('$1,000,000.00');
    expect(formatUsd('999')).toBe('$9.99');
    expect(formatUsd('5')).toBe('$0.05');
    expect(formatUsd('0')).toBe('$0.00');
  });

  it('AC-WEB-03: throws RangeError on non-digit input', () => {
    expect(() => formatUsd('12.34')).toThrow(RangeError);
    expect(() => formatUsd('-100')).toThrow(RangeError);
  });
});
