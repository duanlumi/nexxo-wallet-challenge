// nexxo-fp: 00917ec4
// Test-money top-up form (AC-WEB-03, AC-WEB-04).
import { useRef, useState, type FormEvent } from 'react';
import { describeError, NetworkError } from '../api.ts';
import { createAttemptTracker } from '../idempotency.ts';
import { formatUsd, parseDollars } from '../money.ts';
import type { ApiClient } from '../types.ts';

const RETRY_HINT = 'Not sure it went through. Press the button again to retry safely.';

export function TopUpForm({ api, onDone }: { api: ApiClient; onDone: () => void | Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tracker = useRef(createAttemptTracker()).current;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parsed = parseDollars(amount);
    if (!parsed.ok) {
      setAmountError(parsed.message);
      setFormError(null);
      setSuccess(null);
      return;
    }
    setAmountError(null);
    setFormError(null);
    setSuccess(null);
    const key = tracker.keyFor(JSON.stringify({ amountCents: parsed.cents }));
    setBusy(true);
    try {
      await api.topup(parsed.cents, key);
      tracker.done();
      setAmount('');
      setSuccess(`Added ${formatUsd(parsed.cents)} of test money.`);
      await onDone();
    } catch (err) {
      if (err instanceof NetworkError) {
        setFormError(RETRY_HINT);
      } else {
        tracker.done();
        setFormError(describeError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="topup-title">
      <h2 id="topup-title">Add test money</h2>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="topup-amount">Amount in dollars</label>
          <input
            id="topup-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="10.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-describedby="topup-hint topup-amount-error"
            aria-invalid={amountError !== null}
            disabled={busy}
          />
          <p id="topup-hint" className="hint">
            Test money, $1.00 to $1,000.00 per top-up.
          </p>
          <p id="topup-amount-error" className="error" role="alert">
            {amountError ?? ''}
          </p>
        </div>
        <button type="submit" disabled={busy}>
          {busy ? 'Adding…' : 'Add test money'}
        </button>
      </form>
      {formError !== null && (
        <p className="error" role="alert">
          {formError}
        </p>
      )}
      {success !== null && (
        <p className="status" role="status">
          {success}
        </p>
      )}
    </section>
  );
}
