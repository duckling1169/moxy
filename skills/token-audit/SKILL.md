---
name: token-audit
description: Figure out where Moxy's and its workers' tokens are going and find the one change that saves the most. Run it only when the user asks.
---

# Token audit

## Where to look

Start with `usage_list`. It gives you totals by engine, split into Moxy's own turns and worker turns. Each worker turn also has a usage line in `worker_result`, which helps you spot one expensive worker.

For more detail, use the read-only scripts in `scripts/`:

- `claude-sessions.mjs` shows each Claude session's call count, how big it started, how big it got and how much came from cache.
- `codex-sessions.mjs` does the same for Codex and groups sessions by folder, so you can tell Moxy, workers and brainstorm runs apart.
- `start-split.ps1` measures a fresh Claude session with connectors and skills turned off one at a time. It spends a few tiny Haiku calls, so check with the user first.

agy keeps no readable logs, so `usage_list` is all you get there.

## Making sense of it

Pick the biggest bucket and work out what's driving it:

- **Starting size.** Every call pays for what's loaded up front: the engine's base prompt, tool definitions, skills, connectors and Moxy's startup context.
- **Growth.** Each call re-reads the whole session, so long sessions with lots of tool calls get expensive fast. Usually the fix is rotating sooner or giving workers tighter briefs.
- **Output.** Rarely the problem, but check.

Cached tokens are cheaper, not free. Don't convert tokens into plan percentages, because we don't know how each engine weights cache reads against its limits.

## What to bring back

Lead with the biggest cost and the one change you'd make. Estimate roughly what it saves per call or per turn, and say how `usage_list` will show whether it worked. Be clear about what you measured and what you guessed. Put anything worth remembering in the repo notes.

Don't make the change during the audit. Propose it, and if the user agrees, it becomes its own task.
