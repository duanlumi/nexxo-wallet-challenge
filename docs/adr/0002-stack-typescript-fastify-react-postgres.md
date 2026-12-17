<!-- nexxo-fp: 080c42d3 -->
# 0002 · Stack: TypeScript, Fastify, React, PostgreSQL on Fly.io

- Status: Accepted
- Date: 2026-12-17

## Context

Decision D-1 in the README. The test asks for a frontend and a backend built in about 3 to 4 hours by agents in
parallel, a one-command local run, and a live deployment reviewers can sign up on. The money rules in `AGENTS.md`
need the database itself to refuse unbalanced entries (AC-LED-02), row locks for concurrent transfers (AC-TRF-02)
and 64-bit integers for minor units (AC-LED-01).

## Decision

- Language: TypeScript on Node.js (current LTS, pinned when the project is set up) for both sides, so request and
  response types are shared and parallel workers on the API and the web app cannot drift apart.
- Backend: Fastify 5 with JSON-schema validation on every route; `pg` with plain SQL, no ORM, so locks,
  constraints and transactions are written out and reviewable.
- Database: PostgreSQL. `BIGINT` minor units, a deferred constraint trigger for balanced entries, `SELECT ... FOR
  UPDATE` on the sender's account, `REVOKE UPDATE, DELETE` on journal tables for the app role. Schema changes are
  plain SQL migration files applied in order.
- Frontend: React with Vite, built to static files that Fastify serves, so the app ships as one container.
- Tests: Vitest, test names carry AC IDs.
- Local run: `docker compose up` (app + PostgreSQL).
- Hosting: one container on Fly.io with a Fly-managed PostgreSQL; rolling deploys behind a health check.

Versions and licences checked on the npm registry 2026-12-17, all MIT: fastify 5.12.10, pg 8.23.1, react 19.3.1,
vite 8.4.4, vitest 5.1.2, @fastify/static 11.0.0, @fastify/cookie 11.1.6, @fastify/rate-limit 11.3.0.

## Consequences

- One language keeps briefs short and lets any worker take any task.
- One container and one database keep the deployment small; the API and web app scale together, which is fine at
  this size.
- Raw SQL means more code than an ORM, accepted because the money path must be explicit.

## Alternatives

- Next.js on Vercel with Neon: fastest deploy, but serverless connection handling and long transactions fit a
  ledger poorly, and the frontend/backend boundary is blurred.
- Go API with a React frontend: shows a second language, but types are kept twice and more code fits less well in
  the time box.
