<!-- nexxo-fp: a198cb1b -->
# Agent log

## Tool and model

Claude Code / claude-opus-5-5

## Task

Settle the two open decisions, D-1 (stack) and D-2 (sign-in method), and record them: ADRs, the spec rows that
waited on D-2, the README decisions and authentication sections, and the auth eval row. No app code.

## Files changed

- docs/adr/0002-stack-typescript-fastify-react-postgres.md (new)
- docs/adr/0003-sign-in-with-passkeys.md (new)
- docs/spec.md: AC-AUTH-05 superseded by new rows AC-AUTH-06, AC-AUTH-07, AC-AUTH-08; scope says recipients are
  found by handle (passkey sign-up collects no email); status line
- README.md: run line, Decisions, Authentication trade-offs
- evals/README.md: auth row covers AC-AUTH-06 to 08

## How I checked

- Package versions and licences read from the npm registry (`registry.npmjs.org/<pkg>/latest`): fastify 5.12.10,
  pg 8.23.1, react 19.3.1, vite 8.4.4, vitest 5.1.2, @fastify/static 11.0.0, @fastify/cookie 11.1.6,
  @fastify/rate-limit 11.3.0, @simplewebauthn/server 14.2.1, @simplewebauthn/browser 14.2.0, all MIT.
- `python3 scripts/fingerprint.py check README.md docs/spec.md evals/README.md docs/adr/0002-*.md docs/adr/0003-*.md` → exit 0
- `grep -oE '^\| AC-[A-Z]+-[0-9]{2}' docs/spec.md | sort | uniq -d` → no output (no duplicate AC rows)
- `bash scripts/test-gates.sh` → exit 0

## Parallel

One web-fetch subagent read the Nexxo job page (the test brief) earlier in this session; no other agent changed files.

## Where the human stepped in

The human chose D-1 (TypeScript, Fastify, React, PostgreSQL on Fly.io) and D-2 (passkeys only) from the options
offered. Node.js, Docker and flyctl are not installed on this machine yet.
