<!-- nexxo-fp: edcf6d74 -->
# Wallet specification

Single source of truth for behaviour. Every AC has an ID; tests carry the ID in their names; app commits list the
IDs they cover (`Covers: AC-LED-01`). `scripts/check-spec-refs.sh` only accepts IDs that appear as table rows below.
Change an AC by adding a new row and marking the old one "Superseded by ...", never by rewriting it.
API paths in this file are relative to `/api` (`POST /transfers` is served at `/api/transfers`).

Status: **implemented**. Every row that is not superseded has tests that carry its ID. Stack, sign-in and money are
settled (`docs/adr/0002`, `docs/adr/0003`, `docs/adr/0004`); no row waits on a decision.

## Scope

Users sign up, hold a balance in US dollars, send money to other users by handle, and see their history.
Balances come from a double-entry ledger. A seeded "funding" account lets a new user top up test money.

Out of scope: real payment rails, card data, multiple currencies, FX, KYC, admin UI.

## Operations

| ID | Acceptance criterion |
|---|---|
| AC-OPS-01 | `GET /health` needs no sign-in and returns 200 `{"status":"ok"}` when the database answers `SELECT 1`, and 503 `{"status":"unavailable"}` when it does not. |
| AC-OPS-02 | `npm run migrate` applies each `api/migrations/*.sql` file once, in filename order, each in its own transaction, and records it in `schema_migrations`; a second run applies nothing. A failing file is rolled back, no later file runs, and the command exits non-zero. |

## Ledger

| ID | Acceptance criterion |
|---|---|
| AC-LED-01 | Amounts are stored and computed as integers in minor units; the API carries them as strings of digits. A request with a decimal point, exponent or negative transfer amount is rejected with 422. |
| AC-LED-02 | Every journal entry has at least two postings and the sum of its postings is exactly zero; the database refuses an unbalanced entry (constraint or deferred check), not only the application. |
| AC-LED-03 | A user's balance equals the sum of postings on their account; the cached balance, if any, always matches it (checked by an eval over random transfers). |
| AC-LED-04 | Journal entries and postings are never updated or deleted; a correction is a new reversing entry that references the original. |
| AC-LED-05 | A transfer that would take the sender below zero is rejected and writes nothing. |
| AC-LED-06 | The only currency is USD and the minor unit is the cent: the API carries `"1050"` for $10.50, and the web app shows amounts as dollars with two decimals. |

## Top-up

| ID | Acceptance criterion |
|---|---|
| AC-TOP-01 | `POST /topups` adds test money to the signed-in user's account as one balanced journal entry that debits the funding account and credits the user. It requires an `Idempotency-Key` with the same rules as AC-TRF-01 (same key and body: first result, money moves once; same key, different body: 409). |
| AC-TOP-02 | A top-up amount below `"100"` or above `"100000"` cents ($1.00 to $1,000.00, inclusive) returns 422 and writes nothing. |
| AC-TOP-03 | A top-up that would take the user's top-ups in the current UTC day above `"500000"` cents ($5,000.00) returns 422 and writes nothing; concurrent top-ups by one user never exceed the limit together. |
| AC-TOP-04 | The funding account is a system account: nobody can sign in as it or send to or from it with `POST /transfers` (422), and it is the only account allowed below zero; its balance always equals minus the sum of all top-ups. |

## Transfers

| ID | Acceptance criterion |
|---|---|
| AC-TRF-01 | `POST /transfers` requires an `Idempotency-Key`. The same key with the same body returns the first result and moves money once; the same key with a different body returns 409. |
| AC-TRF-02 | Concurrent transfers from one account never overdraw it and never lose an update (row lock or serializable transaction; checked by a concurrency eval). |
| AC-TRF-03 | A transfer to oneself or to an unknown recipient is rejected and writes nothing. |
| AC-TRF-04 | A transfer is atomic: the journal entry, postings, balance changes and audit record commit together or not at all. |
| AC-TRF-05 | The `Idempotency-Key` header of `POST /transfers` and `POST /topups` is 1 to 128 characters of `A-Z a-z 0-9 _ . : -`; a missing or invalid key returns 422 and writes nothing. Keys are scoped to the signed-in user. A replay carries the header `Idempotent-Replay: true`. A rejected request stores no key, so the same key can be retried. |

## History and audit

| ID | Acceptance criterion |
|---|---|
| AC-HIS-01 | A user sees their own transfers, newest first, with amount, counterparty, time and running balance; never another user's. |
| AC-AUD-01 | Every money change and every sign-in event appends an audit record; each record stores the SHA-256 of the previous record, and a verify command reports the first broken link. |

## Authentication

| ID | Acceptance criterion |
|---|---|
| AC-AUTH-01 | Every money and history endpoint rejects an unauthenticated request with 401 and another user's resource with 403 or 404. |
| AC-AUTH-02 | The user identity comes from the server-side session only, never from a request parameter. |
| AC-AUTH-03 | Sessions are random, at least 128 bits, stored hashed on the server, sent in an `HttpOnly; Secure; SameSite=Lax` cookie, and revocable on sign-out. |
| AC-AUTH-04 | Sign-in attempts are rate limited per account and per IP. |
| AC-AUTH-05 | *Pending decision (README, D-2):* the sign-in method and its credential storage. *Superseded by AC-AUTH-06, AC-AUTH-07, AC-AUTH-08.* |
| AC-AUTH-06 | Sign-up takes a handle (3 to 30 characters of `a-z`, `0-9`, `_`) and registers a passkey (WebAuthn, discoverable credential, user verification required). The server stores only the credential ID, public key, signature counter and transports; no password or shared secret. A handle already taken returns 409 and writes nothing. |
| AC-AUTH-07 | Sign-in uses a discoverable passkey without typing a handle. Each attempt gets a server-stored random challenge of 32 bytes, accepted once within 5 minutes. A response with a wrong, reused or expired challenge, a wrong origin or RP ID, or an invalid signature returns 401 and creates no session. |
| AC-AUTH-08 | A sign-in whose signature counter is non-zero and not greater than the stored counter returns 401 and creates no session (cloned authenticator). *Superseded by AC-AUTH-11.* |
| AC-AUTH-09 | A successful sign-up creates the user, their passkey and their USD account (balance 0) in one transaction, and signs them in. |
| AC-AUTH-10 | `GET /me` returns the signed-in user's handle and account ID; without a valid session it returns 401. `POST /auth/sign-out` revokes the session, after which the same cookie gets 401. |
| AC-AUTH-11 | When the stored or the received signature counter is non-zero, a sign-in whose received counter is not greater than the stored one returns 401 and creates no session (possible cloned authenticator, as in WebAuthn Level 3, step "signCount"). Two zero counters are accepted. |
| AC-AUTH-12 | The per-IP sign-in limit keys on the client address. By default `X-Forwarded-For` is ignored, so a client cannot choose its address; with `TRUST_PROXY_HOPS=1` (behind the Fly.io proxy) it uses the address the proxy appended, the last entry of `X-Forwarded-For`. |

## Web app

| ID | Acceptance criterion |
|---|---|
| AC-WEB-01 | A signed-out visitor sees sign-up (handle field, lower-cased as typed, checked against AC-AUTH-06 before sending) and a one-tap "Sign in with a passkey" button; API errors are shown in plain words next to the form. |
| AC-WEB-02 | A signed-in user sees their handle, balance in dollars with two decimals, a top-up form, a send form, their history and a sign-out button; the app checks `GET /me` on load and after sign-out shows the signed-out screen. |
| AC-WEB-03 | Dollar input such as `10`, `10.5` or `10.50` becomes the cents string `"1050"` by string handling only (no floating point); more than two decimals, signs, exponents, separators or empty input are refused before sending. |
| AC-WEB-04 | Each top-up or send attempt gets one random `Idempotency-Key`; a network retry of that attempt reuses the key, and a new attempt gets a new key. After success the balance and history refresh. |
| AC-WEB-05 | History lists entries newest first with direction, amount, counterparty (or "Top-up"), local time and balance after, and loads older entries on request. |
| AC-WEB-06 | On the signed-out screen, an error from sign-up is shown only in the "Create a wallet" card and an error from sign-in only under the "Sign in with a passkey" button, so a 429 from sign-in never appears under the sign-up button. Starting either action clears both errors. |

