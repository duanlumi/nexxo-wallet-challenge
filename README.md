<!-- nexxo-fp: 0cb8c60e -->
# Wallet

A small wallet: users hold a balance, send money to each other and see their history, backed by a double-entry
ledger. Built for the Nexxo technical test, AI first: agents write the code, under the rules in `AGENTS.md`.

Status: **scaffold**. Process, gates and spec are in place; the app is not written yet.

## Run it

Not yet: one command (`docker compose up`) once the stack is chosen (D-1).

## Scope

See `docs/spec.md`. In: sign-up and sign-in, balance, transfers, history, audit chain. Out: real payment rails,
cards, multiple currencies, KYC, admin.

## How the agents work

- Rules: `AGENTS.md` (the three Nexxo rules, plus spec-first, money and safety rules).
- Roles: main session orchestrates and commits; `lead` briefs and reviews; `worker` executes one brief
  (`.claude/agents/`, `docs/agents/brief-template.md`). Parallel briefs own disjoint files.
- Gates (`docs/adr/0001-agent-process-and-gates.md`): Claude Code hooks while agents work, git hooks at commit,
  CI on every push. Setup once: `git config core.hooksPath .githooks`.
- Evidence: `agent-log/` (one file per task) and `evals/README.md` (how output is checked).

## Decisions

Open decisions are listed as D-n until an ADR records them.

- D-1 Stack (frontend, backend, database, hosting).
- D-2 Sign-in method and credential storage.

## Authentication trade-offs

Written once D-2 is decided.

## Where I stepped in

Filled in as the build goes.
