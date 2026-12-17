// nexxo-fp: 187f4a64
// Transaction history, newest first, with paging controls (AC-WEB-05).
import { describeEntry } from '../history.ts';
import type { HistoryEntry } from '../types.ts';

export function History({
  entries,
  hasMore,
  loadingMore,
  onLoadOlder,
}: {
  entries: HistoryEntry[];
  hasMore: boolean;
  loadingMore: boolean;
  onLoadOlder: () => void;
}) {
  // A malformed row is skipped and reported instead of breaking the whole screen.
  const rows: ReturnType<typeof describeEntry>[] = [];
  let skipped = 0;
  for (const entry of entries) {
    try {
      rows.push(describeEntry(entry));
    } catch {
      skipped += 1;
    }
  }

  return (
    <section className="card" aria-labelledby="history-title">
      <h2 id="history-title">History</h2>
      {rows.length === 0 ? (
        <p className="muted">No transactions yet.</p>
      ) : (
        <ol className="history">
          {rows.map((row) => (
            <li key={row.id} className="history-row">
              <div className="history-main">
                <span className={row.directionLabel === 'Received' ? 'tag tag-in' : 'tag tag-out'}>
                  {row.directionLabel}
                </span>
                <span className="counterparty">{row.counterpartyLabel}</span>
                <span className="muted small">{row.time}</span>
              </div>
              <div className="history-amount">
                <span className="amount">{row.signedAmount}</span>
                <span className="muted small">Balance after {row.balanceAfter}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
      {skipped > 0 && (
        <p className="error" role="status">
          {skipped} {skipped === 1 ? 'entry' : 'entries'} could not be shown.
        </p>
      )}
      {hasMore && (
        <button type="button" className="button-secondary history-more" onClick={onLoadOlder} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load older'}
        </button>
      )}
    </section>
  );
}
