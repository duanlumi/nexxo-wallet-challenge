---
# nexxo-fp: 6205f9ef
name: deploy
description: Deploy the wallet so reviewers can sign up and use it, with secrets kept out of the repo and logs, then smoke-test the live URL and record it in the README. Use when shipping a version to the live URL, when changing hosting or environment variables, or when the live app is down.
---

# Deploy

Rules: `AGENTS.md` ("Quality and safety"). Hosting and stack are decision D-1, recorded in
`docs/adr/0002-stack-typescript-fastify-react-postgres.md` (Fly.io, app `nexxo-wallet-challenge`, `fly.toml`).

## Before deploying

1. `main` is green in CI (`gates` and the test suite) for the exact commit you deploy. A local pass is not enough.
2. The acceptance pass (`acceptance` skill) passed locally on that commit, or its failures are listed and accepted
   by the human.
3. Database changes are additive (new tables or columns, no drop or rewrite of ledger or audit tables); the
   migration runs before the new app version serves traffic.

## Secrets

- Every secret (today only `DATABASE_URL`; sessions are random tokens, so there is no signing key) is set in the host's secret or environment
  settings, never in the repo, a Dockerfile, a log, an agent-log file or chat.
- The repo holds only `.env.example` with names and placeholder values.
- Generate keys with a CSPRNG (for example `openssl rand -base64 32`) directly into the host's settings; do not echo
  them back.
- A secret that was ever committed or printed is rotated, not just deleted.

## Steps

1. Deploy the CI-green commit with the host's own CLI or Git integration, as recorded in the D-1 ADR.
2. Smoke test the live URL:
   - HTTPS only; HTTP redirects to HTTPS;
   - the sign-up page loads; a new `qa-` account can sign up and sign in;
   - the session cookie has `HttpOnly`, `Secure`, `SameSite`;
   - a protected API call without a session returns 401.
3. Run the `acceptance` skill against the live URL.
4. Put the live URL in `README.md` (top, and under "Run it"), with the commit SHA that is live.
5. Finish with the `agent-log` skill: host, commit SHA, smoke-test results with exit codes or HTTP status codes;
   no secret values.

## Rollback

Redeploy the previous green commit. Never roll back by deleting ledger or audit rows.
