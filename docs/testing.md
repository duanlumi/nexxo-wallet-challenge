<!-- nexxo-fp: 92050fc5 -->
# Testing the wallet

How to try the app by hand, locally or on the live URL, and how to run the automated checks. Expected results come
from the acceptance criteria in `docs/spec.md`; each step names the AC it shows.

## 1. Automated checks

```bash
npm install
docker compose up -d db
npm run check      # type-check, all tests (each named with its AC ID), production build: what CI runs
```

The tests create a fresh database on that PostgreSQL server for each run and drop it afterwards
(`api/test/global-setup.ts`); set `DATABASE_URL` to use another server.

## 2. Start the app

| Way | Command | Open |
|---|---|---|
| Live | nothing to run | https://nexxo-wallet-challenge.fly.dev |
| One command | `docker compose up --build` | http://localhost:3000 |
| Development | see "Run it" in `README.md` (`npm run dev:api` and `npm run dev:web`) | http://localhost:5173 |

Health check: `/api/health` returns `{"status":"ok"}` (AC-OPS-01).

Passkeys are bound to the address, so locally:

- Use `localhost`, not `127.0.0.1`: the relying party ID is `localhost` (`RP_ID`).
- Use the port that matches `ORIGIN`: 3000 with Docker, 5173 in development. Another origin gets 401 (AC-AUTH-07).
- Use Chrome, Edge or Firefox. They treat `http://localhost` as a secure context, so WebAuthn and the `Secure`
  session cookie work without HTTPS.

## 3. Get a passkey without a phone or security key

Any passkey works: Touch ID, Windows Hello, iCloud Keychain, a password manager or a security key. To test with
throw-away passkeys, and to have two users on one machine, use Chrome's virtual authenticator:

1. Open DevTools, then **⋮ → More tools → WebAuthn**.
2. Tick **Enable virtual authenticator environment**.
3. **Add** an authenticator: protocol `ctap2`, transport `internal`, **Supports resident keys** and
   **Supports user verification** ticked.

The passkeys it creates are listed in that panel and disappear when DevTools closes. For a second user, open an
Incognito window or another Chrome profile and add a virtual authenticator there too.

## 4. Manual test script

Use new handles each run, for example `qa_alice_1217` and `qa_bob_1217`.

| # | Do | Expect | AC |
|---|---|---|---|
| 1 | Type `Al` or `al-ice` as handle | Error under the field; nothing is sent | AC-WEB-01, AC-AUTH-06 |
| 2 | Type `Alice_X` | Shown as `alice_x` as you type | AC-WEB-01 |
| 3 | Sign up as `qa_alice_…` | Wallet opens: handle, balance `$0.00`, top-up and send forms, empty history | AC-AUTH-06, AC-AUTH-09, AC-WEB-02 |
| 4 | In another window, sign up with the same handle | "taken" error in the sign-up card; nothing created | AC-AUTH-06 |
| 5 | Top up `10.50` | Balance `$10.50`; history shows "Top-up" with balance after | AC-TOP-01, AC-LED-06, AC-WEB-05 |
| 6 | Top up `0.50`, then `1000.01` | Both refused; balance unchanged ($1.00 to $1,000.00 per top-up) | AC-TOP-02 |
| 7 | Top up `10.505`, `-5` or `1e3` | Refused in the form before sending | AC-WEB-03 |
| 8 | Top up `1000` five times, then `1` | The sixth is refused ($5,000.00 per UTC day) | AC-TOP-03 |
| 9 | In the second window, sign up as `qa_bob_…` | Bob's wallet, `$0.00` | AC-AUTH-09 |
| 10 | As Alice, send `3.25` to Bob | Alice's balance drops by $3.25; Bob sees +$3.25 after reload; both histories show it, newest first | AC-TRF-04, AC-HIS-01 |
| 11 | As Alice, send more than the balance | Refused; nothing moves | AC-LED-05 |
| 12 | As Alice, send to herself and to an unknown handle | Both refused; nothing moves | AC-TRF-03 |
| 13 | Sign out | Signed-out screen | AC-AUTH-10, AC-WEB-02 |
| 14 | Sign in with a passkey (no handle) and pick Alice's passkey | Alice's wallet with the same balance and history | AC-AUTH-07 |
| 15 | Run the curl loop below, then click "Sign in with a passkey" within a minute | "Too many attempts" under the sign-in button, not under sign-up | AC-AUTH-04, AC-WEB-06 |

Rate limit from the command line (30 sign-in requests per minute per IP; the 31st and later get 429). A passkey also
gets 429 for 15 minutes after 5 failed sign-ins (AC-AUTH-04):

```bash
for i in $(seq 1 32); do curl -s -o /dev/null -w '%{http_code} ' -X POST http://localhost:3000/api/auth/sign-in/options; done; echo
```

No session, no money: both return 401 (AC-AUTH-01, AC-AUTH-10):

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/transfers
```

Idempotent retries, concurrent transfers and the database refusing unbalanced or edited entries (AC-TRF-01,
AC-TRF-02, AC-TRF-05, AC-LED-02, AC-LED-04) cannot be triggered from the screen; the tests in `api/test/` prove
them, and `evals/live-smoke.ts` replays a top-up against the live app.

## 5. Check the books after a local run

Audit chain (AC-AUD-01); prints `Audit chain OK: <n> records` or the first broken link:

```bash
DATABASE_URL=postgres://wallet:wallet_local@localhost:5432/wallet node api/src/audit/verify.ts
```

Open the database to look at the journal yourself:

```bash
docker compose exec db psql -U wallet -d wallet
```

## 6. End-to-end smoke test of the live app

Signs up two `qa_` users with a software passkey, tops up (with a replay), sends, reads history and signs out:

```bash
node evals/live-smoke.ts
```

Set `BASE_URL` to point it at another deployment.

## 7. Start again from an empty database

This deletes every local user and transaction (the `pgdata` volume):

```bash
docker compose down -v
```
