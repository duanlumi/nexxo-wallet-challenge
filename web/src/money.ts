// nexxo-fp: 6bb7de83
// Dollar input and cents display (AC-WEB-03). String handling only: no Number, parseFloat or floating point.

/** Largest cents value the API accepts (BIGINT maximum, 2^63 - 1). */
const MAX_CENTS = 9223372036854775807n;

export type ParsedAmount = { ok: true; cents: string } | { ok: false; message: string };

function refuse(message: string): ParsedAmount {
  return { ok: false, message };
}

function stripLeadingZeros(digits: string): string {
  return digits.replace(/^0+(?=\d)/, '');
}

/** Turns dollar input such as "10", "10.5" or "10.50" into a cents string such as "1050". */
export function parseDollars(input: string): ParsedAmount {
  if (input === '') return refuse('Enter an amount');
  if (!/^[0-9.]+$/.test(input)) {
    return refuse('Use digits and one decimal point only: no signs, commas, spaces or exponents');
  }

  const parts = input.split('.');
  if (parts.length > 2) return refuse('Use only one decimal point');

  const whole = parts[0] ?? '';
  const fraction = parts[1];
  if (whole === '') return refuse('Enter a number before the decimal point');
  if (fraction === '') return refuse('Enter digits after the decimal point');
  if (fraction !== undefined && fraction.length > 2) return refuse('Use at most two decimal places');

  const cents = stripLeadingZeros(whole + (fraction ?? '').padEnd(2, '0'));
  if (/^0+$/.test(cents)) return refuse('Amount must be greater than zero');
  if (BigInt(cents) > MAX_CENTS) return refuse('Amount is too large');

  return { ok: true, cents };
}

/** Formats a digit string of cents as "12.34". Throws RangeError on anything but ASCII digits. */
export function formatCents(cents: string): string {
  if (!/^[0-9]+$/.test(cents)) throw new RangeError('cents must be a string of ASCII digits');
  const padded = cents.padStart(3, '0');
  const whole = stripLeadingZeros(padded.slice(0, -2));
  return `${whole}.${padded.slice(-2)}`;
}

/** Formats a digit string of cents as a US dollar amount such as "$1,234.50". */
export function formatUsd(cents: string): string {
  const [whole = '0', fraction = '00'] = formatCents(cents).split('.');
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}
