// nexxo-fp: ec491e8d
// Signed-in screen: balance, top-up, send, history and sign-out (AC-WEB-02, AC-WEB-05).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, describeError } from '../api.ts';
import { formatUsd } from '../money.ts';
import type { ApiClient, HistoryEntry, Me } from '../types.ts';
import { History } from './History.tsx';
import { SendForm } from './SendForm.tsx';
import { TopUpForm } from './TopUpForm.tsx';

function isUnauthorised(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

/** Appends older entries, skipping any id already on the list. */
function appendNew(existing: HistoryEntry[], older: HistoryEntry[]): HistoryEntry[] {
  const seen = new Set(existing.map((e) => e.id));
  return [...existing, ...older.filter((e) => !seen.has(e.id))];
}

export function Wallet({ api, me, onSignedOut }: { api: ApiClient; me: Me; onSignedOut: () => void }) {
  const [balance, setBalance] = useState<string | null>(null);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  // Bumped on every first-page load so a stale older-page answer is ignored.
  const generation = useRef(0);
  const signedOutRef = useRef(onSignedOut);
  useEffect(() => {
    signedOutRef.current = onSignedOut;
  }, [onSignedOut]);
  const leave = useCallback(() => signedOutRef.current(), []);

  const loadFirst = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const page = await api.history();
      if (mine !== generation.current) return;
      setBalance(page.balance);
      setEntries(page.entries);
      setNextBefore(page.nextBefore);
      setError(null);
    } catch (err) {
      if (isUnauthorised(err)) {
        leave();
        return;
      }
      setError(describeError(err));
    }
  }, [api, leave]);

  const loadOlder = useCallback(async () => {
    if (nextBefore === null || loadingMore) return;
    const mine = generation.current;
    setLoadingMore(true);
    try {
      const page = await api.history({ before: nextBefore });
      if (mine !== generation.current) return;
      setEntries((prev) => appendNew(prev, page.entries));
      setNextBefore(page.nextBefore);
    } catch (err) {
      if (isUnauthorised(err)) {
        leave();
        return;
      }
      setError(describeError(err));
    } finally {
      setLoadingMore(false);
    }
  }, [api, leave, nextBefore, loadingMore]);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      await api.signOut();
    } catch (err) {
      if (!isUnauthorised(err)) {
        setError(describeError(err));
        setSigningOut(false);
        return;
      }
    }
    setSigningOut(false);
    leave();
  }

  return (
    <div className="stack wallet">
      <section className="card">
        <div className="wallet-header">
          <div>
            <p className="muted">Signed in as</p>
            <p className="handle">{me.handle}</p>
          </div>
          <button type="button" className="button-secondary" onClick={signOut} disabled={signingOut}>
            Sign out
          </button>
        </div>
        <p className="muted">Balance</p>
        <p className="balance">{balance === null ? 'Loading…' : formatUsd(balance)}</p>
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <TopUpForm api={api} onDone={loadFirst} />
      <SendForm api={api} onDone={loadFirst} />

      {balance !== null && (
        <History
          entries={entries}
          hasMore={nextBefore !== null}
          loadingMore={loadingMore}
          onLoadOlder={loadOlder}
        />
      )}
    </div>
  );
}
