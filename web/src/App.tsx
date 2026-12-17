// nexxo-fp: 3274f815
// Application shell: checks GET /me on load (AC-WEB-02) and shows the signed-out or the wallet screen.
import { useEffect, useMemo, useState } from 'react';
import { ApiError, createApiClient, describeError } from './api.ts';
import { SignedOut } from './components/SignedOut.tsx';
import { Wallet } from './components/Wallet.tsx';
import type { Me } from './types.ts';

type State = { kind: 'loading' } | { kind: 'out' } | { kind: 'in'; me: Me } | { kind: 'failed'; message: string };

export function App() {
  const api = useMemo(() => createApiClient(), []);
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    api.me().then(
      (me) => !cancelled && setState({ kind: 'in', me }),
      (err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) setState({ kind: 'out' });
        else setState({ kind: 'failed', message: describeError(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  return (
    <>
      <header className="app-header">
        <h1>Wallet</h1>
      </header>
      <main>
        {state.kind === 'loading' && <p role="status">Loading…</p>}
        {state.kind === 'failed' && <p role="alert" className="error">{state.message}</p>}
        {state.kind === 'out' && <SignedOut api={api} onSignedIn={(me) => setState({ kind: 'in', me })} />}
        {state.kind === 'in' && <Wallet api={api} me={state.me} onSignedOut={() => setState({ kind: 'out' })} />}
      </main>
    </>
  );
}
