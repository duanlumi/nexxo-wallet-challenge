---
# nexxo-fp: 18415a2f
name: agent-log
description: Write the agent-log entry that AGENTS.md rule 2 requires when a task is finished, including which agents ran in parallel. Use at the end of every task (by the main session, lead or any agent that changed files), and when stopping a task as BLOCKED.
---

# Agent log

Rule 2 of `AGENTS.md` is the rule; this skill is the procedure. One task, one new file; never edit a committed log
(the pre-commit hook, CI and the Claude Code hook all block it).

## Steps

1. Create the file once the work is done:
   `bash scripts/new-agent-log.sh <short-task-name> "<tool>" "<model>"`
   It prints `agent-log/<UTC YYYYMMDD-HHMMSS>-<short-task-name>.md`, already fingerprinted.
2. Fill the sections, only with what you observed:
   - **Tool and model:** your own tool and the exact model ID (for example `Claude Code / claude-haiku-5-5`), as
     the script wrote them; no display names.
   - **Task:** the task as given, in one or two sentences; name the brief if there was one.
   - **Files changed:** every path you created or edited.
   - **How I checked:** each command with its real exit code; tests named by AC ID.
   - **Parallel** (when agents ran at the same time): which agents, which briefs, which files each owned.
   - **Where the human stepped in** (optional): decisions or corrections by the human. The README's "Where I
     stepped in" section is built from these.
3. BLOCKED tasks still get a log: say what is missing and what you tried.
4. Check: `python3 scripts/fingerprint.py check <log path>` exits 0.
5. A lead that ran workers writes its own log for the split and the review; each worker writes its own log for its
   brief. Nobody writes or edits another agent's log.
6. Never paste secrets, tokens, session cookies or test passwords into a log.
