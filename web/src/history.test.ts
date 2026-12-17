// nexxo-fp: be805995
// AC-WEB-05: each history row shows direction, signed amount, counterparty, local time and balance after.
import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from './types.ts';
import { describeEntry } from './history.ts';

const BASE: HistoryEntry = {
  id: 'h-1',
  entryId: 'e-1',
  direction: 'in',
  amount: '500',
  counterparty: 'alice',
  createdAt: '2026-12-17T09:30:00Z',
  balanceAfter: '123450',
};

const UTC = { locale: 'en-US', timeZone: 'UTC' };

describe('describeEntry', () => {
  it('AC-WEB-05: a received transfer shows Received, a plus sign and the sender handle', () => {
    const row = describeEntry(BASE, UTC);
    expect(row.id).toBe('h-1');
    expect(row.directionLabel).toBe('Received');
    expect(row.signedAmount).toBe('+$5.00');
    expect(row.counterpartyLabel).toBe('alice');
    expect(row.balanceAfter).toBe('$1,234.50');
  });

  it('AC-WEB-05: a sent transfer shows Sent, a minus sign and the recipient handle', () => {
    const row = describeEntry({ ...BASE, direction: 'out', amount: '1050', counterparty: 'bob' }, UTC);
    expect(row.directionLabel).toBe('Sent');
    expect(row.signedAmount).toBe('-$10.50');
    expect(row.counterpartyLabel).toBe('bob');
  });

  it('AC-WEB-05: test money from top-up is labelled Top-up and counts as Received', () => {
    const row = describeEntry({ ...BASE, counterparty: 'top-up', amount: '10000' }, UTC);
    expect(row.directionLabel).toBe('Received');
    expect(row.counterpartyLabel).toBe('Top-up');
    expect(row.signedAmount).toBe('+$100.00');
  });

  it('AC-WEB-05: a null counterparty is labelled Top-up', () => {
    const row = describeEntry({ ...BASE, counterparty: null }, UTC);
    expect(row.counterpartyLabel).toBe('Top-up');
  });

  it('AC-WEB-05: small amounts keep two decimal places', () => {
    const row = describeEntry({ ...BASE, amount: '5', balanceAfter: '0' }, UTC);
    expect(row.signedAmount).toBe('+$0.05');
    expect(row.balanceAfter).toBe('$0.00');
  });

  it('AC-WEB-05: formats the time in the given time zone and locale', () => {
    const row = describeEntry(BASE, UTC);
    expect(row.time).toMatch(/Dec 17, 2026/);
    expect(row.time).toMatch(/9:30/);
  });

  it('AC-WEB-05: the time changes with the time zone', () => {
    const tokyo = describeEntry(BASE, { locale: 'en-US', timeZone: 'Asia/Tokyo' });
    expect(tokyo.time).toMatch(/Dec 17, 2026/);
    expect(tokyo.time).toMatch(/6:30/);
  });

  it('AC-WEB-05: refuses an amount that is not digits', () => {
    expect(() => describeEntry({ ...BASE, amount: '5.00' }, UTC)).toThrow(RangeError);
  });

  it('AC-WEB-05: refuses an invalid timestamp', () => {
    expect(() => describeEntry({ ...BASE, createdAt: 'not a date' }, UTC)).toThrow(RangeError);
  });
});
