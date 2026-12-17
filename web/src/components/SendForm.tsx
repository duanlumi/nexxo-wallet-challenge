// nexxo-fp: 14d716fd
// Send money to another handle (AC-WEB-03, AC-WEB-04).
import { useRef, useState, type FormEvent } from 'react';
import { describeError, NetworkError } from '../api.ts';
import { normaliseHandle, validateHandle } from '../handle.ts';
import { createAttemptTracker } from '../idempotency.ts';
import { formatUsd, parseDollars } from '../money.ts';
import type { ApiClient } from '../types.ts';

const RETRY_HINT = 'Not sure it went through. Press the button again to retry safely.';

export function SendForm({ api, onDone }: { api: ApiClient; onDone: () => void | Promise<void> }) {
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [toError, setToError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tracker = useRef(createAttemptTracker()).current;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const handleProblem = validateHandle(to);
    const parsed = parseDollars(amount);
    const amountProblem = parsed.ok ? null : parsed.message;
    setToError(handleProblem);
    setAmountError(amountProblem);
    setFormError(null);
    setSuccess(null);
    if (handleProblem !== null || !parsed.ok) return;

    const recipient = normaliseHandle(to);
    const key = tracker.keyFor(JSON.stringify({ to: recipient, amountCents: parsed.cents }));
    setBusy(true);
    try {
      await api.transfer(recipient, parsed.cents, key);
      tracker.done();
      setTo('');
      setAmount('');
      setSuccess(`Sent ${formatUsd(parsed.cents)} to ${recipient}.`);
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
    <section className="card" aria-labelledby="send-title">
      <h2 id="send-title">Send money</h2>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="send-to">Recipient handle</label>
          <input
            id="send-to"
            name="to"
            type="text"
            value={to}
            onChange={(event) => setTo(normaliseHandle(event.target.value))}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="send-to-error"
            aria-invalid={toError !== null}
            disabled={busy}
          />
          <p id="send-to-error" className="error" role="alert">
            {toError ?? ''}
          </p>
        </div>
        <div className="field">
          <label htmlFor="send-amount">Amount in dollars</label>
          <input
            id="send-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="10.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-describedby="send-amount-error"
            aria-invalid={amountError !== null}
            disabled={busy}
          />
          <p id="send-amount-error" className="error" role="alert">
            {amountError ?? ''}
          </p>
        </div>
        <button type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send'}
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
