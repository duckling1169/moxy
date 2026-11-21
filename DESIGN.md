# Moxy design

Moxy gives one user a persistent conversation for orchestrating coding work on a Windows PC. The user can reach it from a phone on the tailnet. The orchestrator plans and delegates work to workers, reviews results, merges changes and explains how to try them. [IMPLEMENTATION.md](IMPLEMENTATION.md) describes the implementation.

## Working loop

Tasks retain their plan, notes, testing instructions, workers and delivery state. Workers in Git repositories get separate worktrees and branches; workers outside a repository use the requested folder. The orchestrator can continue a worker's native conversation. Moxy keeps worktrees and does not copy local configuration or `.env` files into them.

The orchestrator reviews and verifies worker output before delivery. Merging commits remaining worker changes and merges into the repository's delivery branch when the checkout is suitable. `task_update` with `status="completed"` completes a task and records how to try it. It refuses delivery while a task worker or merge is in progress. For a repository task, the revision must be a commit reachable from the delivery branch. A later merge can mark an earlier delivery superseded. Feedback reopens a task via `task_update` with `status="in_progress"`.

Conversation, tasks and worker results survive restart. The orchestrator also keeps short per-repository notes across sessions and can search earlier conversation messages. Messages and worker completions enter an inbox so the orchestrator can respond while workers run. Engine, model and effort changes apply at the next turn boundary. Limit failures can offer a switch and retry.

The orchestrator can read packaged [skills](skills/README.md) when relevant and include them in worker briefs. Brainstorming uses independent ideators, blind review and practical validation. UI work starts with a concrete art brief informed by the design skills.

## Interface

The desktop app shows the conversation, task sidebar and inspector. Tasks are grouped under In progress and Completed; workers without a task appear under Standalone workers. Mobile uses separate views for conversation, tasks, limits and settings. The inspector shows task details or a worker's output and changes. Users can message or stop workers, and stop an orchestrator turn.

Appearance settings are per device. Green is the default accent; existing saved choices, including monochrome, remain available. The chosen accent colours focus rings, selected surfaces, the send button and Learn's score ramp. The isolated preview stores its accent separately from the live app.

Messages can include up to 10 attachments of 25 MiB each. Pending uploads share a 250 MiB budget, must complete within 60 seconds, and expire after 24 hours if not attached to a sent message. Sent attachments remain available. Images open inline and other files download.

Limit checks cover Codex, Antigravity and Claude. The default five-minute timer refreshes Codex and Antigravity and can be disabled in Settings; Claude spends a small Haiku turn and is checked only on manual Recheck. Notifications are opt-in per device and contain the task title and a link, not code or output.

## Boundaries

Services bind to loopback; Tailscale Serve exposes the web app and API. Remote access requires an allowed Tailscale login, and an explicit empty `allowedLogins` list allows nobody. Writes check Host and Origin. A local process that can reach loopback is trusted, including to supply identity headers. The CLI uses a local bearer token, and shutdown is local-only.

Workers run as the Windows user and have network access. Claude runs in auto permission mode; other engines run with full access. Worktrees separate changes, not permissions. Keep Claw and MCP credentials private; workers do not receive orchestrator tools. Install preserves existing Serve mappings, and uninstall preserves data, Claw and Serve configuration.

## Not built yet

External-host worker attachment, worktree cleanup, overlap warnings and a fresh-worker Retry are not implemented. Dedicated merge and acceptance UI is also deferred; feedback happens in the conversation.
