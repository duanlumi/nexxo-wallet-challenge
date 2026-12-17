// nexxo-fp: 8e6e8851
// Signed-out screen: sign-up with a handle, or one-tap sign-in with a passkey (AC-WEB-01).
import { useState, type FormEvent } from 'react';
import type { ApiClient, Me } from '../types.ts';
import { normaliseHandle, validateHandle } from '../handle.ts';
import { describePasskeyError, signInWithPasskey, signUpWithPasskey } from '../passkey.ts';

export function SignedOut({ api, onSignedIn }: { api: ApiClient; onSignedIn: (me: Me) => void }) {
  const [handle, setHandle] = useState('');
  const [handleError, setHandleError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problem = validateHandle(handle);
    setHandleError(problem);
    if (problem !== null) return;
    setError(null);
    setBusy(true);
    try {
      onSignedIn(await signUpWithPasskey(api, handle));
    } catch (err) {
      setError(describePasskeyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      onSignedIn(await signInWithPasskey(api));
    } catch (err) {
      setError(describePasskeyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card" aria-labelledby="signup-title">
        <h2 id="signup-title">Create a wallet</h2>
        <form className="stack" onSubmit={signUp} noValidate>
          <div className="field">
            <label htmlFor="signup-handle">Handle</label>
            <input
              id="signup-handle"
              name="handle"
              type="text"
              value={handle}
              onChange={(event) => setHandle(normaliseHandle(event.target.value))}
              autoCapitalize="off"
              autoComplete="username webauthn"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="signup-handle-error"
              aria-invalid={handleError !== null}
              disabled={busy}
            />
            <p id="signup-handle-error" className="error" role="alert">
              {handleError ?? ''}
            </p>
          </div>
          <button type="submit" disabled={busy}>
            Sign up with a passkey
          </button>
        </form>
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="card stack" aria-labelledby="signin-title">
        <h2 id="signin-title">Already have a wallet?</h2>
        <button type="button" className="button-secondary" onClick={signIn} disabled={busy}>
          Sign in with a passkey
        </button>
      </section>
    </div>
  );
}
