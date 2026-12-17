<!-- nexxo-fp: 0e062193 -->
# 0004 · USD and test-money top-up

- Status: Accepted
- Date: 2026-12-17

## Context

The spec named one currency but not which, and said a seeded funding account lets users top up test money without
saying how much. The app is deployed publicly, so anyone can sign up and top up.

## Decision

- Currency: USD, minor unit the cent (AC-LED-06). Cents make minor-unit handling visible (`"1050"` is $10.50).
- Top-up: `POST /topups`, idempotent like transfers, $1.00 to $1,000.00 per top-up and $5,000.00 per user per UTC
  day (AC-TOP-01 to 03).
- The funding account is a system account, the only one allowed below zero; its balance mirrors all top-ups
  (AC-TOP-04), which gives the ledger a checkable source for all money in the system.

## Consequences

- Reviewers can top up enough to try transfers without creating new accounts.
- The daily limit needs a per-user lock or a serializable check, tested under parallel requests.

## Alternatives

- VND: no fractional unit, simpler, but shows less of the minor-unit handling.
- Per-request limit only: less code, but balances could still be inflated without bound.
- A fixed grant at sign-up and no top-up: simplest, but a reviewer who spends it needs a new account.
