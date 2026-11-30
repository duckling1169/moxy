# Architecture

Moxy is one Node daemon, one SQLite file (`node:sqlite`) and one orchestrator conversation. A React web app talks to the daemon over HTTP and server-sent events. There is no second runtime, broker or workflow engine.

Product behavior and setup are in [README.md](README.md). Day-to-day rules for changing the code are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Backend map

`src/app.ts` composes the daemon and shuts it down. `src/cli.ts` is the `moxy` command.

| Folder                  | What it holds                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src/contracts/`        | Browser-safe types and Zod schemas shared with the web app: API shapes, engine specs, `ModelChoice`, settings, push, attachments.      |
| `src/orchestrator/`     | The orchestrator: store, service, turn loop, inbox, prompt, context handoff and follow-up timers.                                      |
| `src/workers/`          | Worker store and service: start, message, stop, resume turns, reconcile after a restart.                                               |
| `src/tasks/`            | Task store and service: plan, notes, testing steps, delivery and status.                                                               |
| `src/memory/`           | Standing instructions and preferences (`memory.ts`), per-repository project notes (`notes.ts`) and conversation search (`history.ts`). |
| `src/engines/`          | Engine specs, model catalog, limit recovery, `limits/` (quota readers) and `adapters/`.                                                |
| `src/engines/adapters/` | The `Adapter` interface, the registry, `acp/` (Codex, Antigravity) and `claw/` (Claude).                                               |
| `src/repos/`            | Repository lookup, worktree creation and diffs, and the per-repository merge queue.                                                    |
| `src/mcp/`              | MCP server and tool handlers. This is the orchestrator's only way to change state.                                                     |
| `src/web/`              | HTTP server, routes, Tailscale identity and Origin checks, SSE, static files, uploads and the CLI client.                              |
| `src/db/`               | `Database` (single writer, transactions, change revision), row types and `MOXY_SCHEMA` with its upgrades.                              |
| `src/platform/`         | Install, Windows logon task, Tailscale, keep-awake, elevation check and web push.                                                      |
| `src/shared/`           | Small helpers: exec, log, errors, files, clock, ports, http, version, paths, config and settings.                                      |
| `src/testing/`          | `FakeAdapter`, temporary homes and test harnesses. Tests never call real models.                                                       |

Tests sit next to the code as `*.test.ts`. `scripts/` holds the build, preview and check scripts. `tests/` holds the Playwright journeys. `skills/` ships with the package.

## Web map

| Path                          | What it holds                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web/src/App.tsx`, `main.tsx` | App shell, routing between conversation, tasks, limits, settings and Learn.                                                                         |
| `web/src/components/ui/`      | Primitives: shadcn-derived (`dropdown-menu`) and Moxy's own (`Button`, `Text`, `Segmented`, `EmptyState`, and so on).                               |
| `web/src/components/`         | One file or small group per screen: conversation, composer, task list, details, worker details and changes, limits, settings, notifications, Learn. |
| `web/src/hooks/`              | `use-live-state` (snapshot plus SSE), `use-route`, `use-fetched`, `use-stored-state` and layout hooks.                                              |
| `web/src/lib/`                | API client, formatters, status helpers, theme, route parsing, diff parsing, Mermaid and styles.                                                     |
| `web/src/preview/`            | Sample-data replacements for the API and live state, used by the fake-backed preview build.                                                         |
| `web/public/`                 | Web manifest and service worker (`sw.js`) for push.                                                                                                 |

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

1. Everything the orchestrator reacts to goes into the inbox: user messages, worker turn endings, follow-ups that came due. Each item has a unique source id, so a repeat is ignored.
2. The loop runs one orchestrator turn at a time and gives it every pending item. A turn cut off by a stop or a crash releases its items, and they come back with a note.
3. The orchestrator calls tools over MCP. `worker_start` records the worker and its first turn, creates the worktree, then opens a session. The orchestrator turn then ends. Long work never runs inside it.
4. When a worker turn ends, an inbox item wakes the orchestrator. It reads the result with `worker_result`.
5. `worker_merge` commits what is left in the worktree and merges the branch with `--no-ff`. It refuses a dirty delivery checkout, a different branch, a detached HEAD or a conflict. When the new merge commit's second parent matches the worker branch tip, Moxy saves the merge in `refs/moxy/merged/` and reads the worker's diff against its first parent. Once the merge is recorded as completed, Moxy safely removes the clean worker checkout and its branch. Already-merged workers without a verified merge keep their worktree diffs.
6. `task_update` with `status="completed"` needs a revision reachable from the delivery branch and instructions for trying it. It sends the notification.

On restart, every `in_progress` worker turn and merge becomes `cancelled` and goes to the inbox like any ended turn. Leftover sessions are stopped.

The web listener verifies the loopback TCP peer before accepting a Tailscale Serve identity header. It caches the OS ownership verdict for the life of the socket and checks each login against the allowlist. Peer verification requires visibility into the Tailscale process. Local web CLI requests and the separate MCP listener use their own bearer tokens.

## Rules

### Import boundaries

ESLint enforces these in [eslint.config.js](eslint.config.js) with `no-restricted-imports`.

- `src/mcp/` and `src/web/` call services only. They do not import `node:sqlite`, `db/` or any `store`.
- `contracts/`, `orchestrator/`, `workers/`, `tasks/`, `memory/`, `engines/`, `repos/`, `db/` and `shared/` never import `mcp/` or `web/`.
- Only `src/engines/adapters/` imports `@agentclientprotocol/sdk` or the Claw client, process, adapter and runtime modules.
- `web/src` may not use arbitrary Tailwind values, off-scale font sizes or extra radii (`moxy/no-arbitrary-tailwind`).

### Database

The schema version is in `PRAGMA user_version`. `MOXY_SCHEMA` in `src/db/schema.ts` holds the full current schema and a forward-only `upgrades` map. `upgrades[n]` takes a database from version `n - 1` to `n`.

Opening an older database copies it with `VACUUM INTO` to `moxy.db.v<old>.bak`, replacing a previous backup of the same version. It then runs every missing step in one transaction and checks foreign keys. A failed upgrade rolls back and leaves the old data. A database from a newer Moxy is refused. There are no downgrades.

### One adapter shape

`src/engines/adapters/adapter.ts` defines a single ACP-shaped `Adapter`: `newSession`, `loadSession`, and a session with `prompt`, `cancel`, `latestStep` and `close`. Two implementations exist: `acp/` uses the ACP SDK and `@agentclientprotocol/codex-acp`, and `claw/` talks to Claw. Each engine spec says which one it uses and whether it runs with `auto` or `full` permissions. The orchestrator and workers use the same interface. Domain code never knows which adapter is behind it.

### Names and statuses

- Tool names are `noun_verb`: `task_create`, `worker_start`, `follow_up_create`, `notes_update`, `history_search`.
- Statuses are `pending`, `in_progress`, `completed`, `failed` and `cancelled`. Not every record uses all five.

| Record                                | Statuses                                          |
| ------------------------------------- | ------------------------------------------------- |
| Task                                  | `in_progress`, `completed`                        |
| Worker turn, orchestrator turn, merge | `in_progress`, `completed`, `failed`, `cancelled` |
| Follow-up                             | `pending`, `completed`, `cancelled`               |

A worker has no status of its own. It shows the status of its latest turn. Feedback on a `completed` task reopens it with `task_update` and `status="in_progress"`.

### Other rules

- Record intent before every external call (adapter, git) and reconcile after a restart. Never promise exactly-once.
- Spawn application commands through `src/shared/exec.ts`, without a shell.
- Turn text lives in SQLite. Diffs come from git when asked. `moxy prune` previews cleanup against each known repository's main branch. With `--apply`, it uses the same safe checks as automatic cleanup and preserves branches without a durable worker diff. Config and secrets stay files.

## Glossary

Moxy orchestrates workers; each worker runs a model on an engine at an effort.

| Term          | Meaning                                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| orchestrator  | The one long-running conversation. It plans, starts workers, reviews, merges and tells you how to try the result. It also runs on an engine.                |
| worker        | One coding run on a task: a model on an engine at an effort, in its own worktree. It has turns and a native session.                                        |
| engine        | A coding CLI Moxy drives: `claude`, `codex` or `agy`. An engine owns its login and its limits. Defined in `src/contracts/engines.ts`.                       |
| model         | A model an engine offers, such as the ones `model_list` returns.                                                                                            |
| effort        | A reasoning level a model offers. Which levels exist depends on the model.                                                                                  |
| `ModelChoice` | The type `{ engine, model, effort }`. `model` and `effort` can be `null` when the engine reports none.                                                      |
| task          | A record of the work: repository, title, plan, notes, testing steps, status, and the delivered revision with how to try it. Workers belong to a task.       |
| session       | An engine's native conversation. A worker's session lives for one prompt turn, and the next prompt turn resumes the native conversation with `loadSession`. |
| prompt turn   | One prompt sent to a session, run until the engine stops. Stored as a worker turn or an orchestrator turn.                                                  |
| stop reason   | Why a prompt turn ended: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal` or `cancelled`.                                                           |
| follow-up     | A timer the orchestrator sets. When it is due, it becomes an inbox item and wakes the orchestrator.                                                         |
| project note  | One short note per repository: lasting overview, decisions and open threads. Read and written with `notes_read` and `notes_update`.                         |
| memory        | User-wide standing instructions and preferences, loaded on every orchestrator turn. Read and written with `memory_read` and `memory_update`.                |
| skill         | A packaged instruction folder under `skills/`. The orchestrator reads it on demand and gives workers its path.                                              |
