<!-- nexxo-fp: 0cb8c60e -->
# Wallet

A small wallet: users hold a balance, send money to each other and see their history, backed by a double-entry
ledger. Built for the Nexxo technical test, AI first: agents write the code, under the rules in `AGENTS.md`.

Status: **scaffold**. Process, gates, spec and the project skeleton (health check, migrations, CI) are in place;
the wallet features are not written yet.

## Run it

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
- Cost: needs a browser and device with passkey support, and there is no account recovery yet.
- With more time: a second passkey per account, recovery codes, a session list with remote sign-out.

## Where I stepped in

Filled in as the build goes.
