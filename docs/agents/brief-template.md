<!-- nexxo-fp: 2393ac95 -->
# Brief template

Copy this for every task handed to a `worker`. A brief with a missing section is not handed out.

- **Goal:** one sentence: what exists when the task is done.
- **Inputs:** paths to read (spec section, ADR, existing modules).
- **Outputs:** the exact paths the worker may create or change. Parallel briefs never share a path.
- **ACs:** the AC IDs from `docs/spec.md` this task implements; tests carry these IDs in their names.
- **Check command:** the command that must exit 0, for example `npm run typecheck && npx vitest run api/test/ledger` (database: `docker compose up -d db`).
- **Out of scope:** what not to touch or decide (spec, ADRs, other modules, dependencies to add).
- **When unclear:** stop and return the question; do not guess.

## Example

- **Goal:** post a transfer as a balanced journal entry.
- **Inputs:** `docs/spec.md` (Ledger), `docs/adr/0004-usd-and-test-money-top-up.md`.
- **Outputs:** `<ledger module path>`, `<ledger test path>`.
- **ACs:** AC-LED-01, AC-LED-02, AC-LED-03.
- **Check command:** `npm run typecheck && npx vitest run api/test/ledger` exits 0; no `float`/`Number(` on amounts in the diff.
- **Out of scope:** HTTP layer, auth, schema migrations other than the ledger tables.
- **When unclear:** stop and ask (for example: overdraft allowed or not).
