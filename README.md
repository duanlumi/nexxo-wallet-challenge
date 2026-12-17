<!-- nexxo-fp: 0cb8c60e -->
# Wallet

A small wallet: users hold a balance, send money to each other and see their history, backed by a double-entry
ledger. Built for the Nexxo technical test, AI first: agents write the code, under the rules in `AGENTS.md`.

**Live:** https://nexxo-wallet-challenge.fly.dev (commit `3d0117c`, Fly.io Singapore, Managed PostgreSQL).
Sign up needs a browser with passkey support (current Chrome, Safari, Edge or Firefox).

Status: **feature complete and deployed**. Sign up and sign in with a passkey, top up test dollars, send
money by handle, see history. Every acceptance criterion in `docs/spec.md` has tests that carry its ID.

## Run it

Live: https://nexxo-wallet-challenge.fly.dev. Locally:

```bash
docker compose up --build
```

Then open http://localhost:3000. Health check: http://localhost:3000/api/health.

Development (Node.js 26, Docker):

```bash
npm install
docker compose up -d db
cp .env.example .env
npm run migrate
npm run dev:api    # API on :3000
npm run dev:web    # web app on :5173, proxies /api
npm run check      # type-check, tests, build: what CI runs
```

## Scope

See `docs/spec.md`. In: sign-up and sign-in, balance in USD, test-money top-up, transfers, history, audit chain. Out: real payment rails,
cards, multiple currencies, KYC, admin.

## How money is handled

- Amounts are `BIGINT` cents in PostgreSQL, `bigint` in TypeScript and digit strings in JSON; the web app turns
  `10.50` into `"1050"` by string handling. No floating point anywhere on the money path.
- Every transfer and top-up is one balanced journal entry. The database itself refuses an unbalanced entry, a user
  balance below zero, and any UPDATE or DELETE on the journal (`api/migrations/0001_ledger.sql`).
- `POST /api/transfers` and `POST /api/topups` require an `Idempotency-Key`. A retry with the same key and body
  returns the first result and moves nothing; the same key with another body gets 409. The key, the money and the
  audit record commit in one transaction.
- Concurrency: accounts are locked in id order, so parallel and crossing transfers neither overdraw nor deadlock
  (tested with parallel requests).
- Audit: every money change and sign-in event appends a record holding the SHA-256 of the previous one.
  `DATABASE_URL=... node api/src/audit/verify.ts` reports the first broken link.

## How the agents work

- Rules: `AGENTS.md` (the three Nexxo rules, plus spec-first, money and safety rules).
- Roles: main session orchestrates and commits; `lead` briefs and reviews; `worker` executes one brief
  (`.claude/agents/`, `docs/agents/brief-template.md`). Parallel briefs own disjoint files.
- Gates (`docs/adr/0001-agent-process-and-gates.md`): Claude Code hooks while agents work, git hooks at commit,
  CI on every push. Setup once: `git config core.hooksPath .githooks`.
- Evidence: `agent-log/` (one file per task) and `evals/README.md` (how output is checked).

## Decisions

Open decisions are listed as D-n until an ADR records them. None open.

- D-1 Stack: TypeScript, Fastify, React (Vite), PostgreSQL, one container on Fly.io
  (`docs/adr/0002-stack-typescript-fastify-react-postgres.md`).
- D-2 Sign-in: passkeys only, discoverable credentials, hashed server-side sessions
  (`docs/adr/0003-sign-in-with-passkeys.md`).

## Authentication trade-offs

Passkeys only (`docs/adr/0003-sign-in-with-passkeys.md`).

- Why: one-tap sign-in that resists phishing, and the server holds no secret that could sign anyone in.
- Cryptography: the private key stays on the user's authenticator and signs a fresh 32-byte server challenge on
  each sign-in; the server checks the signature, origin and RP ID against the stored public key. Session tokens are
  256-bit random values; only their SHA-256 is stored, in an `HttpOnly; Secure; SameSite=Lax` cookie.
- Rate limits: sign-in is limited per client IP (the Fly.io proxy hop is trusted, `X-Forwarded-For` is not
  otherwise) and per passkey (5 failures in 15 minutes).
- Cost: needs a browser and device with passkey support, and there is no account recovery yet. Someone who knows a
  passkey's credential ID can lock that account's sign-in for 15 minutes, without being able to sign in.
- With more time: a second passkey per account, recovery codes, a session list with remote sign-out, a shared
  rate-limit store across app instances, and a cleanup job for expired sessions and challenges.

## Where I stepped in

Filled in as the build goes.
