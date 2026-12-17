// nexxo-fp: e538e417
// Turns one history entry from the API into the strings a history row shows (AC-WEB-05).
import { formatUsd } from './money.ts';
import type { HistoryEntry } from './types.ts';

export interface HistoryRow {
  id: string;
  directionLabel: 'Received' | 'Sent';
  signedAmount: string;
  counterpartyLabel: string;
  time: string;
  balanceAfter: string;
}

export interface DescribeOptions {
  locale?: string;
  timeZone?: string;
}

export function describeEntry(e: HistoryEntry, opts: DescribeOptions = {}): HistoryRow {
  if (e.direction !== 'in' && e.direction !== 'out') {
    throw new RangeError('history direction must be "in" or "out"');
  }
  const received = e.direction === 'in';

  const when = new Date(e.createdAt);
  if (Number.isNaN(when.getTime())) throw new RangeError('history createdAt must be an ISO 8601 time');

  const time = new Intl.DateTimeFormat(opts.locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: opts.timeZone,
  }).format(when);

  return {
    id: e.id,
    directionLabel: received ? 'Received' : 'Sent',
    signedAmount: `${received ? '+' : '-'}${formatUsd(e.amount)}`,
    counterpartyLabel: e.counterparty === null || e.counterparty === 'top-up' ? 'Top-up' : e.counterparty,
    time,
    balanceAfter: formatUsd(e.balanceAfter),
  };
}
