# Architecture

Moxy is one Node daemon, one SQLite file (`node:sqlite`) and one orchestrator conversation. A React web app talks to the daemon over HTTP and server-sent events. There is no second runtime, broker or workflow engine.

The rules for changing the code are in [AGENTS.md](AGENTS.md). Setup and checks are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Backend map

`src/app.ts` composes the daemon and shuts it down. `src/cli.ts` is the `moxy` command.

| Folder                  | What it holds                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| `src/contracts/`        | Types and Zod schemas shared with the web app.                                                      |
| `src/orchestrator/`     | The orchestrator: turn loop, inbox, prompt, context handoff and follow-up timers.                   |
| `src/workers/`          | Workers: start, message, stop, resume, and reconcile after a restart.                               |
| `src/tasks/`            | Tasks: plan, testing steps, delivery and status.                                                    |
| `src/recall/`           | Notes, internal projects, preferences and conversation search.                                      |
| `src/usage/`            | Per-turn token usage: session log readers, the `turn_usage` store and the usage line.               |
| `src/learn/`            | Learn: topics, objective scores, review schedule and the tutor. See [docs/learn.md](docs/learn.md). |
| `src/engines/`          | Engine specs, model catalog, limit readers and recovery, and `adapters/`.                           |
| `src/engines/adapters/` | The `Adapter` interface, `acp/` (Codex, Antigravity) and `claw/` (Claude).                          |
| `src/repos/`            | Repository lookup, worktrees, diffs, the merge queue and cleanup.                                   |
| `src/mcp/`              | MCP tools. The only way the orchestrator and the tutor change state.                                |
| `src/web/`              | HTTP routes, Tailscale identity and Origin checks, SSE, static files, uploads and the CLI client.   |
| `src/db/`               | `Database` (single writer, transactions, change revision) and `MOXY_SCHEMA` with its upgrades.      |
| `src/platform/`         | Install, logon task, Tailscale, keep-awake and web push.                                            |
| `src/shared/`           | Small helpers: exec, log, errors, files, paths, config and settings.                                |
| `src/testing/`          | `FakeAdapter`, temporary homes and test harnesses.                                                  |

Unit tests sit next to the code as `*.test.ts`. `tests/` holds the Playwright journeys, `scripts/` the build and preview scripts, and `skills/` Moxy's built-in skills.

## Web map

| Path                     | What it holds                                                                                        |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `web/src/App.tsx`        | App shell and routing between the conversation, tasks, limits, settings and Learn.                   |
| `web/src/components/ui/` | Primitives: shadcn's `dropdown-menu`, and Moxy's own `Button`, `Text`, `Segmented`, `Tabs` and more. |
| `web/src/components/`    | One file or a small group per screen.                                                                |
| `web/src/hooks/`         | Live state (snapshot plus SSE), routing, fetching and stored preferences.                            |
| `web/src/lib/`           | API client, formatters, theme, diff parsing and Mermaid.                                             |
| `web/src/preview/`       | Sample data for the fake-backed preview.                                                             |
| `web/public/`            | Web manifest and the service worker for push.                                                        |

## Request flow

```mermaid
flowchart LR
  user["User message"] --> inbox["Inbox"]
  inbox --> orch["Orchestrator turn"]
  orch -->|"task_create"| task["Task"]
  orch -->|"worker_start"| worker["Worker in its own worktree"]
  task --- worker
  worker -->|"turn ends"| inbox
  orch -->|"worker_merge"| merge["Merge into delivery branch"]
  merge -->|"task_update completed"| notify["Push notification"]
```

1. Everything the orchestrator reacts to goes into the inbox: user messages, ended worker turns and due follow-ups. Each item has a unique source id, so Moxy ignores a repeat.
2. One orchestrator turn runs at a time and gets every pending item. If a stop or a crash cuts a turn off, its items come back with a note.
3. The orchestrator calls tools over MCP. `worker_start` takes four brief fields (`title`, `why`, `task` and `check`), records the worker, creates the worktree and opens a session, and then the orchestrator turn ends. Long work never runs inside an orchestrator turn.
4. When a worker turn ends, an inbox item wakes the orchestrator. It reads the result with `worker_result`. Each worker turn records its stop reason when available. ACP turns retain the last 50 tool titles and statuses, a total count, session warnings, and up to 2 KB of stderr on early or failed turns. The default result shows the last five steps and abbreviated warnings. Each orchestrator and worker turn also writes one `turn_usage` row: the model call count, fresh input, cache read, cache write and output tokens, and the context at turn end. The adapter reports what the engine sends with the prompt response (Codex and Antigravity). Moxy fills the rest from the engine's own session log, read-only, keyed by the native session id: `~/.claude/projects/` for Claude and `~/.codex/sessions/` for Codex. Anything no source reports stays null. `worker_result` shows a `usage:` line per turn, and `usage_list` totals the rows by engine and role.
5. `worker_merge` commits what is left and merges the branch with `--no-ff`. It refuses a dirty checkout, the wrong branch, a detached HEAD or a conflict. Moxy saves the merge under `refs/moxy/merged/`, so the worker's diff stays readable, and then removes the worktree and its branch. If Moxy cannot verify the merge, it keeps the worktree.
6. `task_update` with `status="completed"` needs a revision on the delivery branch and steps to try it. It sends the notification.

After a restart, every turn and merge that was `in_progress` becomes `cancelled` and goes to the inbox like an ordinary ended turn.

Moxy builds every worker brief in `src/workers/prompt.ts` from the four fields. The first message starts with the folder, then (for Git workers) the branch and base commit, then the `## Why`, `## Task` and `## How to check` sections and the attached skills. The worker keeps `why` as its summary, and the first turn stores the rendered message. A later message starts with the folder alone. For Git workers Moxy checks the checkout identity before running the turn and before committing a merge. Turn diagnostics record commits ahead of base and uncommitted paths at the end of the turn. An empty worktree or new uncommitted changes observed in the main checkout produce warnings. These observations do not identify who edited a file. An empty worker merge returns `no changes to merge` and keeps the worktree available for a follow-up.

## Database

In the web composer, typing `/` or `@` at the start or after whitespace opens a menu from `GET /api/menu`. A `/` pick inserts the skill name. An `@` pick adds a chip for an open task, a known repo or an engine. The message carries the chips as `{ kind, id }`. At ingress `src/orchestrator/references.ts` resolves each `/name` to its skill, checks each reference, and stores both with the inbox item. An unknown skill is refused with `No skill called X`. The orchestrator reads skills as `Skills: /name (path)` and chips as `Mentioned: @task:id "title" @repo:path @engine:codex`, with no record contents. A repo path counts as known once it is sent.

Turn text, tasks and Learn live in SQLite. The orchestrator can call `image_attach` with an absolute local PNG, JPEG, WebP or GIF path and an optional display name. Moxy copies the image into uploads and stores its attachment metadata on the running turn. Chat thumbnails open the full image through the authenticated upload route. Diffs come from git when asked. Config and tokens stay in files.

The orchestrator streams reply text into its turn while the turn runs. When a Codex turn ends with explicit `commentary` and `final_answer` message phases (`_meta.jetbrains.air.phase` on each ACP message chunk), Moxy stores the commentary in the turn's `progress` list and keeps only the final answer as `output`. A reply with no phases, a failed or cancelled turn, or a turn with no final answer keeps all its text in `output`. The web app folds `progress` into a closed disclosure above the answer.

Limit readers that fail with an upstream outage (HTTP 408, 429 or 5xx, or a network error) mark the engine's reading `temporary`. The web app then shows "Usage temporarily unavailable" with the last readings marked stale, and keeps the raw error behind a disclosure. Sign-in and other errors stay visible as errors.

`PRAGMA user_version` holds the schema version. `MOXY_SCHEMA` in `src/db/schema.ts` holds the current schema and a forward-only `upgrades` map, where `upgrades[n]` goes from version `n - 1` to `n`.

Version 15 is the baseline for existing databases. Version 17 adds `workers.why`. For a supported upgrade, Moxy first copies the database to `moxy.db.v<old>.bak`. It then runs the missing steps in one transaction and checks the foreign keys. A failed upgrade rolls back, so the old data stays as it was. Moxy refuses a database from a newer version.

Version 18 imports each nonempty task notes field and repository notes document verbatim as one independent note. It records available source timestamps and provenance and starts note history at import. It also records a baseline revision for each saved preference. The upgrade creates no projects.

Version 19 adds nullable session and context measurements to turn usage and records session reset events. Historical measurements remain unknown. `context_list` and `rotation_list` are read-only MCP tools available to the orchestrator and workers. Supply ISO timestamps `from` and `to` for a half-open range, optionally filter by engine, role or session, and pass the returned `next` as `after` for the next page. Pages default to 50 rows and are limited to 100, in insertion order. Turn context values and usage fields are token counts; calls counts model calls. Rotation `context_used` and `threshold` are in `context_unit`, which is `percent` for Claude (its adapter reports a percentage of the window) and `tokens` otherwise; `context_tokens` is the separately measured token context, when known. Null means unreported or unknown. First and last context are observations within the turn, not aggregate input; session state describes whether the turn started fresh, resumed or was unknown. Orchestrator reset reasons are `context_window` (context reached 50% of the model's window), `baseline` (context reached 4x the session's startup size), `turn_limit` (20 turns when no baseline is known), `configuration`, `failover`, `failure`, `cancellation`, `restart` and `resume_fallback`. The first three are rotations: the orchestrator checks them when the next turn starts, using the context measured at the end of the previous turn. Each reason links to the audit session used next. Usage is attributed to the session of the turn's start. Worker sessions that start fresh after an earlier one record `resume_fallback` (a resume was attempted and failed) or `unknown`; these are not threshold rotations. Session identifiers are local audit identifiers.

Version 20 adds `preference_events` and `note_events`. Each preference or note add, update, delete or restore writes one row in the matching table, in the same transaction as the versioned write. The row holds the action, the item id and name, the new revision, the time, and the running orchestrator turn (and, for notes, the task) when known. It never holds content. The conversation also carries one `event` entry for each preference event. Its text comes from `preference_versions` at the event's revision, and the web app shows it as a one-line row that expands to the rule. Note events produce no row.

The orchestrator manages notes and projects through MCP. Notes are versioned Markdown documents. Links to tasks, projects and repositories aid discovery, and the body explains where the note applies. Note edits, link changes and deletion create revisions, and restore creates a new current revision. Preferences keep their own tools and startup behavior, with revision history for edits, deletion and restoration.

Projects describe ongoing purposes. Tasks and repositories can belong to several projects or none. Retirement preserves links. A task may link to several repositories while its execution repository continues to supply the default worker location and delivery path. Task details include a bounded page of note references. The task screen fetches note text in revision-pinned pages when opened. A fresh orchestrator session gets task pointers and can retrieve the associated notes with `task_get`, `note_search` and `note_read`.

## Adapters

`src/engines/adapters/adapter.ts` defines one `Adapter` shape: `newSession`, `loadSession`, and a session with `prompt`, `cancel`, `latestStep` and `close`. `acp/` implements it with the ACP SDK, and `claw/` with Claw. The orchestrator, workers and the Learn tutor all use it, so domain code never knows which engine runs.

The Claude orchestrator limits built-in tool definitions at startup through Claw's `tools` option. ToolSearch loads Moxy's MCP tools on demand. Workers and Learn use Claude's default built-in tool set with their existing permissions.

## Statuses

| Record                                | Statuses                                          |
| ------------------------------------- | ------------------------------------------------- |
| Task                                  | `in_progress`, `on_hold`, `completed`, `dropped`  |
| Worker turn, orchestrator turn, merge | `in_progress`, `completed`, `failed`, `cancelled` |
| Follow-up                             | `pending`, `completed`, `cancelled`               |

A worker shows the status of its latest turn. Feedback on a `completed` task reopens it as `in_progress` and is saved in a linked note.

## Glossary

| Term          | Meaning                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| orchestrator  | The one long-running conversation. It plans, starts workers, reviews, merges and reports. It runs on an engine.                                                           |
| worker        | One coding run on a task, in its own worktree, with its own turns and native session.                                                                                     |
| engine        | A coding CLI Moxy drives: `claude`, `codex` or `agy`. An engine owns its login and its limits.                                                                            |
| model         | A model that an engine offers.                                                                                                                                            |
| effort        | A reasoning level that a model offers.                                                                                                                                    |
| `ModelChoice` | `{ engine, model, effort }`. `model` and `effort` can be `null`.                                                                                                          |
| task          | The record of the work: plan, testing steps, status, optional execution repository and delivered revision.                                                                |
| session       | An engine's native conversation. The next prompt turn resumes it with `loadSession`.                                                                                      |
| prompt turn   | One prompt sent to a session, run until the engine stops.                                                                                                                 |
| stop reason   | Why a prompt turn ended: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal` or `cancelled`.                                                                         |
| follow-up     | A timer the orchestrator sets. When it comes due, it wakes the orchestrator.                                                                                              |
| project       | An internal record of an ongoing purpose with optional task and repository associations.                                                                                  |
| note          | A searchable, versioned Markdown document with optional task, project and repository links.                                                                               |
| preference    | A standing rule saved as its own entry. A fresh session loads the entries switched on and lists the titles of the rest; the orchestrator searches those.                  |
| skill         | A folder of instructions with a `SKILL.md`. Built-in skills are in `skills/`; user skills are in the `skills` folder of Moxy's data directory and override built-in ones. |
