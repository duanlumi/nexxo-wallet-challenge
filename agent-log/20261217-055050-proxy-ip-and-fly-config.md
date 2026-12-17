<!-- nexxo-fp: 72333f3a -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5 (main session)

## Task

Prepare deployment while `lead` builds the web app: key the per-IP sign-in limit on the real client address
behind the Fly.io proxy, add the Fly.io config, and write the web app acceptance criteria.

## Files changed

- docs/spec.md: AC-AUTH-12 (client address behind a proxy); new "Web app" section AC-WEB-01 to AC-WEB-05
- api/src/server.ts: `trustProxyHops` option, applied as a trust function (Fastify 5 types take no number)
- api/src/config.ts: `TRUST_PROXY_HOPS` (default 0, 0 to 5)
- api/src/main.ts: passes it to the app
- api/test/proxy.test.ts (new)
- fly.toml (new): region sin, health check /api/health, rolling deploys, TRUST_PROXY_HOPS=1

## How I checked

- `npm run typecheck` → exit 0
- `npx vitest run api` → exit 0 (11 files, 210 tests), including AC-AUTH-12: X-Forwarded-For ignored by
  default; with one hop the proxy-appended address is the client and a spoofed first entry does not help
- `flyctl config validate` → needs a Fly.io login; not validated yet
- fingerprint check on the staged files and `bash scripts/test-gates.sh` → see the commit hooks (exit 0)

## Parallel

`lead` was building the web app at the same time; this task touched none of its files (web/).

## Where the human stepped in

The human asked for all code work to be done without asking.
