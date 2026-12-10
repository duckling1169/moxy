---
name: next-priority
description: "Runs a small-batch, iterative refinement loop on a repository: proposes the single highest-value targeted addition, modification, or deletion, implements and verifies it on approval, optionally commits, and repeats. Use when incrementally hardening a codebase, cleaning up tech debt, or invoking /next-priority; do not use for large greenfield builds, multi-PR rewrites, or open-ended brainstorming."
---

# Next priority

You're improving a repo one small change at a time. Start by reading the
repo's notes, README or AGENTS.md, recent commits, failing tests, and what
the user cares about, and run the checks once for a baseline.

## Core rules

1. One priority at a time. Propose the single most valuable change right
   now: what it is, why it matters, which files it touches, how you'll
   verify it, and what could break. If it's too big for one sitting,
   propose its first slice. Things you notice along the way go on a list
   for later rounds.
2. Approval gate. Nothing gets built until it's approved. The approver can
   say yes, skip, or adjust, and skipped ideas tell you about their taste.
   Usually the user approves. When an orchestrator approves for them, it
   only says yes to in-scope changes that keep existing behavior working,
   pass the checks, add no dependencies, delete no data, and leave git
   history alone. Anything else gets escalated to the user.
3. Verify each change. Run the repo's checks plus a test or a real try of
   the specific thing you changed. If it fails, fix it or revert it before
   moving on. Commit one change per commit, only if asked.
4. No busywork. Renames, reshuffles, and polish nobody will notice don't
   count. Deletions and simplifications are high-value priorities, often
   higher than additions. When returns drop off, stop cleanly instead of
   making churn to keep going.

## Each round, report

What changed, how you verified it, and what you'd do next, in a few lines.
When you stop, because returns dropped off, you hit the round limit, or the
next change is really a bigger project, hand back what's left, best first.
