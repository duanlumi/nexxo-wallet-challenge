<!-- nexxo-fp: 0cb8c60e -->
# Wallet

A small wallet: users hold a balance, send money to each other and see their history, backed by a double-entry
ledger. Built for the Nexxo technical test, AI first: agents write the code, under the rules in `AGENTS.md`.

**Live:** https://nexxo-wallet-challenge.fly.dev (commit `59917ff`, Fly.io release v3, Singapore, Managed PostgreSQL).
Sign up needs a browser with passkey support (current Chrome, Safari, Edge or Firefox). No passkey device? Chrome's
virtual authenticator works: see [docs/testing.md](docs/testing.md).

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

To test by hand: [docs/testing.md](docs/testing.md) has the passkey setup, a step-by-step script with the AC each
step shows, the audit chain check and how to reset the local database.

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
- D-3 Money: USD in cents; test-money top-ups of $1.00 to $1,000.00, at most $5,000.00 per user per UTC day
  (`docs/adr/0004-usd-and-test-money-top-up.md`).

## Authentication trade-offs

Passkeys only (`docs/adr/0003-sign-in-with-passkeys.md`).

- Why: one-tap sign-in that resists phishing, and the server holds no secret that could sign anyone in.
- Cryptography: the private key stays on the user's authenticator and signs a fresh 32-byte server challenge on
  each sign-in; the server checks the signature, origin and RP ID against the stored public key. Session tokens are
  256-bit random values; only their SHA-256 is stored, in an `HttpOnly; Secure; SameSite=Lax` cookie.
- Rate limits: sign-in is limited per client IP (the Fly.io proxy hop is trusted, `X-Forwarded-For` is not
  otherwise) and per account, counted on its passkey's credential ID (one passkey per account; 5 failures in 15 minutes).
- Cost: needs a browser and device with passkey support, and there is no account recovery yet. Someone who knows a
  passkey's credential ID can lock that account's sign-in for 15 minutes, without being able to sign in.
- With more time: a second passkey per account, recovery codes, a session list with remote sign-out, a shared
  rate-limit store across app instances, and a cleanup job for expired sessions and challenges.

## Where I stepped in

Agents wrote all of the code, tests, spec and docs. I set the rules, made the decisions, and did the steps an agent
must not do on its own. Each step is also recorded under "Where the human stepped in" in the matching
`agent-log/` file.

**Process.** I asked the agents to carry over the process and gates from an earlier project of mine (AGENTS.md
rules, lead/worker roles, briefs, fingerprint and commit-line checks as hooks and CI, an append-only agent log). I
asked how agents choose between `lead` and `worker`, and had them check how nesting works before changing anything.
I kept the skill set small (four skills) and left `worker` unchanged.

**Decisions.** I made every decision that shapes the product, choosing from options the agents laid out with their
trade-offs:

- D-1 stack: TypeScript, Fastify, React and PostgreSQL on Fly.io ([ADR 0002](docs/adr/0002-stack-typescript-fastify-react-postgres.md)).
- D-2 sign-in: passkeys only ([ADR 0003](docs/adr/0003-sign-in-with-passkeys.md)).
- Money: USD in cents, top-ups of $1.00 to $1,000.00, at most $5,000.00 per user per UTC day
  ([ADR 0004](docs/adr/0004-usd-and-test-money-top-up.md)).

**Permissions.** Agents do not widen their own permissions. I added the command allowlist in
`.claude/settings.json` by hand. I then allowed the main session to commit and push finished AC groups. Later I
allowed all code work without asking. Logins, secrets, cost and destructive actions still came back to me.

**Corrections.**

- An agent said the GitHub repo had no remote yet. I pointed out that it was already created and connected.
- I changed my git email to my GitHub no-reply address and had the agents rewrite the commits. The pre-push hook
  blocked the force push that this needed. I chose to keep the first commit as it was (old email) and rebase the
  rest on top of it, rather than turn off the hook.

**Deployment.** I created the Fly.io account and logged in myself. I approved the cost: one shared-cpu-1x machine
with 512 MB and the Managed Postgres Developer plan. The agents did the deploy, the live smoke test and the audit
chain check. Billing on the Fly.io account is mine to manage; agents do not enter payment details.

**Testing by hand.** I tested the app myself in a browser with a passkey. My manual test found that a sign-in
error (a 429 from the rate limit) showed under the sign-up button. I chose to fix it at once: an agent added
AC-WEB-06, wrote the failing test first, then fixed the screen.

**Review.** I asked for a check of the repo against the Nexxo brief, with no code changes. That check found two
claims in `evals/README.md` that the repo did not back up yet:

- An independent review of the code that `lead` wrote without a second reviewer. I chose to run that review rather
  than drop the claim. A fresh agent, kept away from the agent logs and commit messages, reviewed the auth and
  money code against the spec. It found no critical issues and listed open findings, recorded in
  `agent-log/20261217-080817-independent-review-auth-money.md`.
- A static check for floating point on the money path. I chose to add the check (now in CI) rather than reword the
  claim.

Before closing, I asked for two more reviews of the repo itself (docs, spec, ADRs, skills, agent config, logs),
again with no code review, and told the agent not to commit while it reviewed:

- The first found 12 mismatches. The worst was the live line in this README: it still named release v2, while the
  release v3 deploy had failed on a paused database. I added a card on Fly.io and resumed the database; another
  session checked the live app again and updated the line. The rest were stale docs: the spec still marked
  "draft", the `acceptance` skill written for email and passwords with a `qa-` prefix that handles refuse,
  `evals/README.md` naming a superseded AC and claiming a review per task, ADR 0002 describing locks and `REVOKE`
  differently from the code, and a brief-template example pointing at an ADR that does not exist.
- The second review, after that session, confirmed the live line was fixed and the other ten were still open. I
  then asked for all of them to be fixed, committed and pushed. Committed agent logs and ADRs stay as written, as
  the append-only rule requires, so older logs still name models in mixed forms.

**What the agents caught themselves.** In review, `lead` found a deadlock risk in a worker's ledger code and fixed
it by locking accounts in id order. A worker's audit tests found an ordering bug in the chain check, which `lead`
fixed. The main session noticed that the database URL with its password had been printed in
tool output during the deploy. It rotated the password at once and stored the new URL as a Fly secret without
printing it. The incident is recorded, without the secret, in the deploy agent log.
An agent also noticed that the live machine was stopped every 5 minutes even with auto-stop off. That matches
Fly.io's limit for accounts with no card on file, which only the account owner can lift. I added a card and
resumed the paused database; the machine has kept running since.
