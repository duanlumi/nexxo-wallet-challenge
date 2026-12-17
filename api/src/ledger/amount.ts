// nexxo-fp: 650f75f2
// USD amounts in integer cents (AC-LED-01, AC-LED-06). Pure bigint arithmetic, no floating-point conversion.

export const MAX_AMOUNT = 9223372036854775807n; // 2^63 - 1, the BIGINT maximum

const DIGITS_ONLY = /^[0-9]+$/;

export class AmountError extends Error {
  readonly code: 'invalid_amount' = 'invalid_amount';

  constructor(message: string) {
    super(message);
    this.name = 'AmountError';
  }
}

export function parseAmount(input: unknown): bigint {
  if (typeof input !== 'string') {
    throw new AmountError('amount must be a string of digits');
  }
  if (!DIGITS_ONLY.test(input)) {
    throw new AmountError('amount must be a string of ASCII digits, no sign, point or exponent');
  }
  const cents = BigInt(input);
  if (cents > MAX_AMOUNT) {
    throw new AmountError('amount exceeds the maximum');
  }
  return cents;
}

export function parsePositiveAmount(input: unknown): bigint {
  const cents = parseAmount(input);
  if (cents === 0n) {
    throw new AmountError('amount must be greater than zero');
  }
  return cents;
}

export function formatAmount(cents: bigint): string {
  return cents.toString();
}

export function formatDollars(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  const dollars = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, '0');
  return `${sign}${dollars.toString()}.${rest}`;
}
