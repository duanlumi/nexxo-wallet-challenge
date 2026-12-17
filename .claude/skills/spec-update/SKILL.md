---
# nexxo-fp: b8d0685d
name: spec-update
description: Add, supersede or settle acceptance criteria in docs/spec.md (the wallet's single source of truth), and record the decision behind a change as an ADR. Use before writing code for any new or changed behaviour, when a brief needs an AC that does not exist yet, or when an open decision (D-n, "Pending decision") is settled.
---

# Spec update

Rules live in `AGENTS.md` ("Spec first"); this skill is the procedure.

## Steps

1. Read `docs/spec.md` and the ADRs the change touches. If the change needs a decision the human has not made
   (stack, sign-in method, money policy, scope), stop and ask; do not write the AC.
2. Pick the ID: `AC-<AREA>-NN`, with an existing area (`OPS`, `LED`, `TOP`, `TRF`, `HIS`, `AUD`, `AUTH`, `WEB`) or a new short upper-case
   area. NN is the next free number in that area; never reuse a number. Check:
   `grep -oE 'AC-[A-Z]+-[0-9]{2}' docs/spec.md | sort | uniq -d` prints nothing.
3. Add a table row `| AC-XXX-NN | <criterion> |` in the right section. Write it so one automated test can prove it:
   observable result, named inputs, exact status code or value.
4. Changing an existing AC: never rewrite it. Add the new row, then mark the old one by appending
   ` *Superseded by AC-XXX-NN.*` to its text. A *Pending decision* row is settled the same way.
5. A decision behind the change (why this method, this trade-off) goes in a new `docs/adr/NNNN-<slug>.md`
   (template: `docs/adr/README.md`); an ADR it replaces only gains a "Superseded by NNNN" line. Settling D-n also
   moves it from "Decisions" open items in `README.md` to a one-line summary that links the ADR.
6. If the AC needs a new kind of evaluation, add its row to `evals/README.md`.
7. Check: `bash scripts/test-gates.sh` exits 0; `python3 scripts/fingerprint.py check <changed files>` exits 0.
8. Finish with the `agent-log` skill. The commit that later implements the AC lists it: `Covers: AC-XXX-NN`.
