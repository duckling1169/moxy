# Moxy implementation

[DESIGN.md](DESIGN.md) owns product behavior. This document owns how Moxy is built.

## Principles

- One daemon, one SQLite file, one orchestrator conversation. No second runtime, broker, workflow engine or agent framework.
- One shared ACP-shaped `Adapter` runs both the orchestrator and workers across ACP (primary) and Claw engines. Moxy adds tasks, worktrees, merges, device access and limits.
- Review is an orchestrator turn, not a stored lifecycle. The orchestrator reads results and runs checks; heavier review is another worker with a review prompt.
- The orchestrator completes a task with `task_update` (`status="completed"`) once it has reviewed, merged and verified the work. The user's feedback reopens it (`status="in_progress"`).
- Record intent before every external call (adapters, Git), and reconcile after a restart. Never promise exactly-once; never launch a duplicate silently.
- No legacy code, deprecated paths, compatibility shims or aliases; replace code outright. The database is the one exception: schema changes raise the version and add a forward-only upgrade step so existing installs keep their data.
- Name things well and keep code DRY. Add an abstraction only when two real callers need it.
- No explanatory code comments. Names, types and small functions explain the code. Always credit the source of copied or adapted code, ideas and designs.

## Decisions

- **Runtime:** Node 24 LTS; `engines` and CI move together. One package, one daemon.
- **Storage:** SQLite through `node:sqlite`, one writer, short transactions (schema v4). Turn text lives in SQLite; diffs come from git. Anything large later kept on disk is written before the row that references it. Config and secrets stay files.
- **Adapters:** `engines/adapters/adapter.ts` defines one ACP-shaped `Adapter` interface (`newSession`, `loadSession`, `prompt`, `cancel`, `latestStep`, `close`) implemented by `engines/adapters/acp` (primary, using `@agentclientprotocol/sdk` and `@agentclientprotocol/codex-acp`) and `engines/adapters/claw` (`@enderfga/claw-orchestrator` `>=7.23.4 <8` with startup compatibility checks and crash restart). Engine specs declare `adapter: { kind: 'acp' | 'claw', id }` and `permissions: 'auto' | 'full'`. ACP selects an advertised full-access session mode for `full`, fails if advertised modes lack one, and proceeds with permission requests automatically approved when no modes are advertised.
- **Import boundaries:** Enforced by ESLint (`no-restricted-imports`): `mcp/` and `web/` call services only (never stores or SQL); domain folders never import `mcp/` or `web/`; only `engines/adapters/*` import the ACP SDK or the Claw client/runtime.
- **Web:** `node:http`, SSE and the existing React/Vite/Tailwind/shadcn stack. Shared Zod schemas live in a browser-safe `contracts/` folder. Add Hono, TanStack Query or a router only for a demonstrated need.
- **UI preview:** a separate `/preview/` static build aliases API/live state to tab-local sample adapters and blocks connections with a document CSP. It shares the real App and existing authenticated static hosting. Build/publish commands and artifact retention are documented in [Learn preview](docs/research/learn-preview.md).
- **Tests:** Vitest with `FakeAdapter` for domain tests and real `AcpAdapter`/`ClawAdapter` tests against fake processes; Playwright journeys against the fake preview. Automated tests never call real models.
- **Not adopted:** XState, LangGraph, an ORM, a DI framework, a plugin loader, generic base classes.

## How it works

### The turn loop

Everything the orchestrator reacts to goes into a durable **inbox**: user messages, worker completed/failed/cancelled events, limit errors and merge results. The daemon runs one orchestrator turn at a time, and a turn's message puts user messages before worker events. Starting a turn assigns every pending item to it in one transaction. A completed or failed turn keeps its items; a turn cancelled by a stop or crash releases them when interrupted, and they are delivered again with a note that the earlier turn was cut off. The conversation is the user's inbox items plus the orchestrator turns (`Message` with `role: 'user' | 'orchestrator'`); there is no separate messages table.

Each turn takes every pending item, so several quick user messages get one reply. Items carry a source ID (`user:<id>`, `worker:<id>:<turn>`), and a repeated ID is ignored, so the same completion cannot be recorded twice. Items that arrive during a turn wait for the next one.

Chat attachments are uploaded to the local Moxy home under `uploads/<id>/<sanitized name>`. The user message's inbox body stores the attachment metadata, and the orchestrator receives absolute paths, media types and byte sizes. Upload writes follow the message route's identity and origin rules with a binary content type. Downloads and inline images require the same identity checks. Each message allows 10 files of 25 MiB each. Drafts share a 250 MiB budget, expire after 24 hours, and have a 60-second upload deadline.

Long work never runs inside an orchestrator turn. The orchestrator calls `worker_start`, then the turn ends. A worker's completion arrives later as a new inbox item. This keeps the conversation responsive without per-task orchestrator sessions.

The orchestrator prompt lists the four packaged skills by name, front-matter description and absolute path under the package root. It reads full instructions on demand and passes their paths or short text to workers. Missing or malformed skill files are skipped. Skills ship in the package and do not depend on engine-specific discovery; Impeccable's Moxy usage note explains the guidance-only integration.

### Timers

The orchestrator can schedule a follow-up with `follow_up_create` ("retry when Claude's limits reset at 15:00", "check this worker in an hour"). Timers are rows with a due time (`pending`, `completed`, `cancelled`). A scheduler turns each due timer into an inbox item, marks it `completed` and wakes the orchestrator loop.

### Memory

Task notes hold one task's progress. Moxy also keeps user-wide memory that applies to every task: the user's standing instructions, loaded on every orchestrator turn, and notes about the user's preferences and corrections, which the orchestrator reads and updates through `memory_read`/`memory_update`. Each repository can also have one short project note holding lasting overview, decisions and open threads, indexed in handoff and read or updated through `notes_read`/`notes_update`. Earlier conversation is searchable with `history_search` and readable around a hit with `history_read`. Store only what cannot be looked up again; keep pointers to repos, files and revisions rather than copies. Keep the per-turn overhead (instructions, tool definitions, memory) small and stable so engines can cache it.

### Tasks

A task is a row: repo, title, plan and decisions, testing notes, and status `in_progress` or `completed` (with the delivered revision and how to try it). The UI displays the stored status directly. Feedback on a `completed` task sets it back to `in_progress` and is appended to its notes; a `completed` task takes no new workers until it is reopened. Workers belong to a task, or stand alone when the user starts one directly; a task's workers must work in the task's repo.

The orchestrator keeps task detail out of its own context. It reads and writes task notes through tools, so a fresh native session can be rebuilt from the task rows and recent messages.

### Workers

`worker_start` records the worker and its first turn in one transaction (engine, model, effort, task and the planned worktree), then creates the worktree, then opens an `AdapterSession` via the engine's adapter (`acp` or `claw`). A worker's status is its latest turn's status (`in_progress`, `completed`, `failed`, `cancelled`). Each turn's input, output, model and effort are stored with the turn in SQLite; diffs come from git when asked. A session lives for one turn, and the next turn resumes the engine's native conversation via `loadSession`. Every engine gets the same worker rules (`WORKER_PROMPT`: wait for subagents, run commands in the foreground, write plain commands) and the same block on Moxy's own tools. Claude and Grok run in `auto` permission mode; all other engines run with `full` access. `npm run check:workers` checks this live.

On restart, every `in_progress` worker turn is marked `cancelled` and posted to the inbox like any other ended turn, every leftover session is stopped via `reconcileSessions`, and sessions with no running turn are reported as orphaned. Stopping Moxy marks running turns `cancelled` and cancels active sessions before shutting down adapters.

Worktrees follow [DESIGN.md](DESIGN.md): a sibling `<repo>-worktrees` checkout and a `moxy/` branch for every engine, kept with no `.env` copying.

### Merging and delivery

`worker_merge(task_id, worker_id)` records an intent row in `merges`, then waits its turn in a per-repo queue. It commits any changes left in the worker's worktree, checks that the repo's main checkout is on the worker's base branch with no uncommitted tracked changes, and merges the worker branch with `--no-ff`, or does nothing if the branch is already merged. It records the resulting revision (`completed`). It marks the merge `failed` and leaves the checkout untouched when dirty, on another branch, on a detached HEAD, or conflicting; the orchestrator resolves a failure with a worker or a question. A merge still `in_progress` at a restart is marked `cancelled`. `task_update(task_id, status="completed", revision, how_to_try)` completes the task and sends a push notification for a new or changed delivery. It requires nonempty instructions, no `in_progress` task workers or merges, and, for repo tasks, a commit reachable from the delivery branch. A later merge into the same repo marks earlier deliveries as superseded.

### Orchestrator handoff

Engine, model or effort (`ModelChoice`) changes apply at the next turn boundary. A change, or a session that has used most of its context, starts a new native session seeded with the open tasks, their notes and the recent conversation. The same mechanism recovers from a lost native session when `loadSession` returns `loaded: false`. Limit and rate-limit failures attach engine, reset time and a suggested fallback to the failed turn, and the UI offers switch-and-retry.

Rotation uses the latest turn's official occupancy when available: ACP `usage_update` (`used`/`size`, including the Codex ACP adapter), or Claw's `/session/status` `stats.contextPercent`, read before closing the session. Claw's zero percentage can mean unavailable and is treated as unknown; billable token totals are not occupancy. At 80% occupancy the next turn starts fresh. Without a current occupancy report, rotation uses 128,000 observed characters: rendered input, final output, serialized Moxy MCP responses (including errors), and ACP tool inputs/results/content. Repeated ACP snapshots count only growth per tool and field; MCP responses also represented in ACP events may be counted twice, conservatively. Only sizes are recorded, and late MCP responses cannot charge a stopped turn or a changed session epoch. A 20-turn guard applies in both paths. Failures, cancellations and engine/model/effort changes clear the session and its counters.

The fallback remains 128,000 characters (roughly 32,000 text tokens), rather than raising it to compensate for the newly counted traffic: tool volume dominates final replies, and hidden reasoning, engine prompts and unreported native tools still make this an underestimate. Official occupancy takes precedence over that estimate. Rotation stays at turn boundaries, so a single large turn can still exceed a context window. This does not alter the handoff budget or engine compaction.

### Edges

- **MCP** (loopback 18797): stateless Streamable HTTP, POST only, behind a bearer token kept in `mcp-token`. It serves the orchestrator's tools; external-host attachment is not implemented.
- **Web API and SSE** (loopback 18798 behind Tailscale Serve): snapshot plus change events with a revision number, published after commit. `moxy say` posts to `/api/messages` and reads conversation from `/api/state` using a local bearer token kept in `web-token`.
- **Claw** (loopback 18796): private to `engines/adapters/claw/`.
- Tailscale identity checks, Host and Origin checks, the local CLI bearer and push rules follow [DESIGN.md](DESIGN.md). Processes that reach loopback are trusted and can supply identity headers.

## Orchestrator tools

`task_create`, `task_update`, `task_get`, `task_list`, `worker_start`, `worker_message`, `worker_stop`, `worker_list`, `worker_result`, `worker_merge`, `model_list`, `limit_list`, `follow_up_create`, `follow_up_cancel`, `follow_up_list`, `memory_read`, `memory_update`, `notes_read`, `notes_update`, `history_search`, `history_read`. `worker_start` needs a model and effort the engine reports, when it reports any. Completions arrive through the inbox, so there is no tool for waiting on workers.

Task mutations (`task_create`, `task_update`) acknowledge the task id, title, status, changed field names and delivery revision without echoing the task text. `task_get` caps plan, notes, testing and how-to-try text at 2,000 characters each; `full=true` retrieves every field in full. `worker_result` returns the latest turn by default, caps input/output/error at 4,000 characters each and the diff patch at 8,000. `turn=<number>` selects an earlier turn; `full=true` removes text and diff limits and includes all turns unless one is selected. Full diff retrieval bypasses the ordinary web diff's patch and new-file size/count limits. Omission markers give character or turn counts and the retrieval call. `worker_list` returns the newest 20 by default, with `offset`, `limit` (1–100), an `active=true` running-worker filter, a total and the next offset. Its omission marker gives the remaining count and continuation. These are presentation limits: full task records, worker turn inputs/outputs and history stay in SQLite, and diffs still come from Git.

## Layout

```text
src/
  app.ts           daemon composition and shutdown
  cli.ts           CLI entry point
  contracts/       browser-safe engine metadata, API schemas, event types
  db/              connection, single-writer lock, transactions, schema v4 and upgrades
  orchestrator/    store, service, turn loop, inbox, prompt, context handoff, follow-ups
  tasks/           task store and service
  workers/         worker store and service
  memory/          user memory, project notes, conversation history search
  engines/         specs, model catalog, limit recovery, limits/, adapters/acp, adapters/claw
  repos/           repo resolution, worktrees, per-repo merge
  mcp/             MCP transport and tool handlers
  web/             server, client, identity, routes, SSE, static, uploads
  platform/        install, logon task, Tailscale, power, push
  shared/          exec, log, errors, files, clock, paths, ports, http, version, config, settings
  testing/         FakeAdapter, temporary homes, test helpers
web/src/
  components/      UI components and shadcn primitives (components/ui/)
  lib/             API client, SSE live state, formatters, helpers
  preview/         isolated browser preview adapters
tests/             Playwright journeys
```

## Credits

- The inbox, timers and memory design follows William Hu's [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents) (Anthropic, 2026).
- Engine icons in `web/src/components/engine-icon.tsx` are from [Lobe Icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg` 1.104.0, MIT).
- The web app uses [shadcn/ui](https://ui.shadcn.com) components (MIT) and [Lucide](https://lucide.dev) icons (ISC).
- Review as a parent turn or reviewer worker follows the delegation patterns of [Roo Code](https://docs.roocode.com/features/boomerang-tasks), Claude Code subagents and [OpenHands](https://www.openhands.dev/blog/20260506-the-verification-stack).
