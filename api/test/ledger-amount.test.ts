// nexxo-fp: 7e5785c4
// AC-LED-01 and AC-LED-06: USD cent amounts as integer bigint, parsed from and formatted to digit strings.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AmountError,
  MAX_AMOUNT,
  formatAmount,
  formatDollars,
  parseAmount,
  parsePositiveAmount,
} from '../src/ledger/amount.ts';

const BAD_INPUTS: Array<[string, unknown]> = [
  ['a number', 1050],
  ['a bigint', 1050n],
  ['null', null],
  ['undefined', undefined],
  ['an object', { amount: '1050' }],
  ['an array', ['1050']],
  ['an empty string', ''],
  ['a leading space', ' 1050'],
  ['a trailing space', '1050 '],
  ['a space between digits', '10 50'],
  ['a tab', '\t1050'],
  ['a trailing newline', '1050\n'],
  ['a plus sign', '+1050'],
  ['a minus sign', '-1050'],
  ['a decimal point', '10.50'],
  ['a leading decimal point', '.50'],
  ['a trailing decimal point', '10.'],
  ['a lowercase exponent', '1e3'],
  ['an uppercase exponent', '1E3'],
  ['a signed exponent', '1e+3'],
  ['a lowercase hex prefix', '0x10'],
  ['an uppercase hex prefix', '0X1F'],
  ['Arabic-Indic digits', '١٠٥٠'],
  ['fullwidth digits', '１０５０'],
  ['a dollar sign', '$10.50'],
  ['leading letters', 'abc1050'],
  ['trailing letters', '1050abc'],
  ['a currency code', 'USD 1050'],
  ['an underscore separator', '1_000'],
  ['a comma separator', '1,050'],
];

describe('parseAmount', () => {
  it('AC-LED-01 parses a string of digits into bigint cents', () => {
    expect(parseAmount('1050')).toBe(1050n);
    expect(typeof parseAmount('1050')).toBe('bigint');
  });

  it('AC-LED-01 accepts zero', () => {
    expect(parseAmount('0')).toBe(0n);
  });

  it('AC-LED-01 accepts leading zeros', () => {
    expect(parseAmount('007')).toBe(7n);
    expect(parseAmount('000')).toBe(0n);
  });

  it.each(BAD_INPUTS)('AC-LED-01 rejects %s', (_label, input) => {
    expect(() => parseAmount(input)).toThrow(AmountError);
  });

  it('AC-LED-01 rejects an empty string', () => {
    expect(() => parseAmount('')).toThrow(AmountError);
  });

  it('AC-LED-01 accepts the BIGINT maximum 2^63-1', () => {
    expect(parseAmount('9223372036854775807')).toBe(MAX_AMOUNT);
    expect(MAX_AMOUNT).toBe(2n ** 63n - 1n);
  });

  it('AC-LED-01 rejects 2^63, one above the BIGINT maximum', () => {
    expect(() => parseAmount('9223372036854775808')).toThrow(AmountError);
  });

  it('AC-LED-01 rejects a value far above the BIGINT maximum', () => {
    expect(() => parseAmount('99999999999999999999999999')).toThrow(AmountError);
  });

  it('AC-LED-01 keeps values above 2^53 exact', () => {
    const value = '9007199254740993';
    expect(parseAmount(value)).toBe(9007199254740993n);
    expect(formatAmount(parseAmount(value))).toBe(value);
  });

  it('AC-LED-01 throws an AmountError with code invalid_amount', () => {
    try {
      parseAmount('10.50');
      expect.unreachable('parseAmount should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AmountError);
      expect(err).toBeInstanceOf(Error);
      expect((err as AmountError).code).toBe('invalid_amount');
    }
  });

  it('AC-LED-01 does not use Number, parseFloat, parseInt or Math in the module', async () => {
    const source = await readFile(
      path.join(import.meta.dirname, '..', 'src', 'ledger', 'amount.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/Number\(/);
    expect(source).not.toMatch(/parseFloat|parseInt/);
    expect(source).not.toMatch(/\bMath\./);
  });
});

describe('parsePositiveAmount', () => {
  it('AC-LED-01 parses a positive amount', () => {
    expect(parsePositiveAmount('1')).toBe(1n);
    expect(parsePositiveAmount('00100')).toBe(100n);
  });

  it('AC-LED-01 rejects zero', () => {
    expect(() => parsePositiveAmount('0')).toThrow(AmountError);
    expect(() => parsePositiveAmount('000')).toThrow(AmountError);
  });

  it.each(BAD_INPUTS)('AC-LED-01 rejects %s', (_label, input) => {
    expect(() => parsePositiveAmount(input)).toThrow(AmountError);
  });

  it('AC-LED-01 rejects 2^63 and accepts the maximum', () => {
    expect(() => parsePositiveAmount('9223372036854775808')).toThrow(AmountError);
    expect(parsePositiveAmount('9223372036854775807')).toBe(MAX_AMOUNT);
  });

  it('AC-LED-01 throws an AmountError with code invalid_amount for zero', () => {
    try {
      parsePositiveAmount('0');
      expect.unreachable('parsePositiveAmount should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(AmountError);
      expect((err as AmountError).code).toBe('invalid_amount');
    }
  });
});

describe('formatAmount', () => {
  it('AC-LED-06 formats cents as a string of digits', () => {
    expect(formatAmount(1050n)).toBe('1050');
    expect(formatAmount(0n)).toBe('0');
    expect(formatAmount(5n)).toBe('5');
  });

  it('AC-LED-06 formats the BIGINT maximum exactly', () => {
    expect(formatAmount(MAX_AMOUNT)).toBe('9223372036854775807');
  });

  it('AC-LED-06 round-trips through parseAmount', () => {
    for (const cents of [0n, 1n, 99n, 100n, 1050n, 123456789n, 9007199254740993n, MAX_AMOUNT]) {
      expect(parseAmount(formatAmount(cents))).toBe(cents);
    }
  });
});

describe('formatDollars', () => {
  it('AC-LED-06 shows two decimals for whole and fractional amounts', () => {
    expect(formatDollars(1050n)).toBe('10.50');
    expect(formatDollars(5n)).toBe('0.05');
    expect(formatDollars(0n)).toBe('0.00');
    expect(formatDollars(100n)).toBe('1.00');
    expect(formatDollars(123400n)).toBe('1234.00');
    expect(formatDollars(10n)).toBe('0.10');
  });

  it('AC-LED-06 shows a leading minus for negative amounts', () => {
    expect(formatDollars(-1050n)).toBe('-10.50');
    expect(formatDollars(-5n)).toBe('-0.05');
    expect(formatDollars(-100n)).toBe('-1.00');
  });

  it('AC-LED-06 formats the BIGINT maximum and minimum exactly', () => {
    expect(formatDollars(MAX_AMOUNT)).toBe('92233720368547758.07');
    expect(formatDollars(-MAX_AMOUNT)).toBe('-92233720368547758.07');
  });

  it('AC-LED-06 keeps values above 2^53 exact', () => {
    expect(formatDollars(9007199254740993n)).toBe('90071992547409.93');
  });
});
