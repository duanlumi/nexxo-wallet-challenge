<!-- nexxo-fp: 62effcb0 -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Step 0 before parallel feature work: the project skeleton for ADR 0002 (one npm package, Fastify API under `/api`,
React web app, PostgreSQL), a real health check and migration runner with tests, Docker Compose for the one-command
run, a Dockerfile, and a CI job that type-checks, tests and builds.

## Files changed

- package.json, package-lock.json, tsconfig.json, vite.config.ts, vitest.config.ts, .env.example
- api/src/config.ts, api/src/db/pool.ts, api/src/db/migrate.ts, api/src/routes/health.ts, api/src/server.ts,
  api/src/main.ts, api/migrations/README.md
- api/test/db.ts, api/test/global-setup.ts, api/test/health.test.ts, api/test/migrate.test.ts
- web/index.html, web/src/main.tsx, web/src/App.tsx
- Dockerfile, .dockerignore, docker-compose.yml, .github/workflows/gates.yml (new `app` job)
- docs/spec.md (AC-OPS-01, AC-OPS-02; API paths are relative to `/api`), docs/adr/0002 (follow-up: project setup),
  docs/agents/brief-template.md (check command), README.md (run and development commands)

## How I checked

- `npm install` → exit 0
- `docker compose up -d db` → exit 0
- `npm run typecheck` → exit 0
- `npm test` → exit 0, 6 tests: AC-OPS-01 (200 ok, 503 unavailable), AC-OPS-02 (order and once, rollback and stop,
  command exits 1 on failure, command exits 0 and applies)
- `npm run build` → exit 0
- `docker compose up -d --build` → exit 0; `curl http://localhost:3000/api/health` → 200 `{"status":"ok"}`;
  `curl http://localhost:3000/` → 200; app log "No pending migrations"; then `docker compose down`
- `python3 scripts/fingerprint.py check --staged` → exit 0; `check-repo-hygiene.sh --staged` → exit 0;
  `bash scripts/test-gates.sh` → exit 0
- The CI `app` job has not run yet: the repository has no remote.

## Parallel

None; one agent. The skeleton is shared by every later task, so it was not split.

## Where the human stepped in

The human asked for step 0 (skeleton, CI, command permissions). The permission allowlist is left to the human to
add, because agents must not widen their own permissions.
