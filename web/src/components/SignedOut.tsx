// nexxo-fp: 8e6e8851
// Signed-out screen: sign-up with a handle, or one-tap sign-in with a passkey (AC-WEB-01). Each action shows its
// errors in its own card (AC-WEB-06).
import { useState, type FormEvent } from 'react';
import type { ApiClient, Me } from '../types.ts';
import { normaliseHandle, validateHandle } from '../handle.ts';
import { describePasskeyError, signInWithPasskey, signUpWithPasskey } from '../passkey.ts';

export function SignedOut({ api, onSignedIn }: { api: ApiClient; onSignedIn: (me: Me) => void }) {
  const [handle, setHandle] = useState('');
  const [handleError, setHandleError] = useState<string | null>(null);
  const [signUpError, setSignUpError] = useState<string | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function clearErrors() {
    setSignUpError(null);
    setSignInError(null);
  }

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problem = validateHandle(handle);
    setHandleError(problem);
    if (problem !== null) return;
    clearErrors();
    setBusy(true);
    try {
      onSignedIn(await signUpWithPasskey(api, handle));
    } catch (err) {
      setSignUpError(describePasskeyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    if (busy) return;
    clearErrors();
    setBusy(true);
    try {
      onSignedIn(await signInWithPasskey(api));
    } catch (err) {
      setSignInError(describePasskeyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SignedOutView
      handle={handle}
      handleError={handleError}
      signUpError={signUpError}
      signInError={signInError}
      busy={busy}
      onHandleChange={(value) => setHandle(normaliseHandle(value))}
      onSignUp={signUp}
      onSignIn={signIn}
    />
  );
}

export type SignedOutViewProps = {
  handle: string;
  handleError: string | null;
  signUpError: string | null;
  signInError: string | null;
  busy: boolean;
  onHandleChange: (value: string) => void;
  onSignUp: (event: FormEvent<HTMLFormElement>) => void;
  onSignIn: () => void;
};

export function SignedOutView(props: SignedOutViewProps) {
  const { handle, handleError, signUpError, signInError, busy } = props;
  return (
    <div className="stack">
      <section className="card" aria-labelledby="signup-title">
        <h2 id="signup-title">Create a wallet</h2>
        <form className="stack" onSubmit={props.onSignUp} noValidate>
          <div className="field">
            <label htmlFor="signup-handle">Handle</label>
            <input
              id="signup-handle"
              name="handle"
              type="text"
              value={handle}
              onChange={(event) => props.onHandleChange(event.target.value)}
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
        {signUpError !== null && (
          <p className="error" role="alert">
            {signUpError}
          </p>
        )}
      </section>

      <section className="card stack" aria-labelledby="signin-title">
        <h2 id="signin-title">Already have a wallet?</h2>
        <button type="button" className="button-secondary" onClick={props.onSignIn} disabled={busy}>
          Sign in with a passkey
        </button>
        {signInError !== null && (
          <p className="error" role="alert">
            {signInError}
          </p>
        )}
      </section>
    </div>
  );
}
