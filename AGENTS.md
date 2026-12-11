# AGENTS.md

The rules for changing Moxy, for people and coding agents. Moxy is a TypeScript daemon (`src/`) with a React web app (`web/src/`). [ARCHITECTURE.md](ARCHITECTURE.md) has the layout and the glossary. [CONTRIBUTING.md](CONTRIBUTING.md) has setup and the checks.

## Verify

- While you work, run focused tests: `npx vitest run <path>`.
- Before you finish a code change, run `npm run check`.
- For UI changes, run `npm run web:preview` and look at desktop and mobile. Then run `npm run test:web`.
- For docs-only changes, run `npm run format:check` and check the links.
- Report what you ran. Never say a check passed if it did not run.

## Boundaries

ESLint enforces the first three.

- `src/mcp/` and `src/web/` call services only. No SQL, no `db/`, no stores.
- Other `src/` folders never import `mcp/` or `web/`.
- Only `src/engines/adapters/` imports the ACP SDK or the Claw client.
- Spawn commands through `src/shared/exec.ts`, with no shell.
- Record intent before every external call (adapter or git), and reconcile after a restart. Never promise exactly-once.
- Use official interfaces only: Claw HTTP, the ACP and MCP SDKs, the Codex app-server, `agy` headless commands, Claude stream-json, Tailscale and OS APIs. No process or transcript scraping, no private endpoints, and no reading OAuth tokens from files.
- Keep authentication, worker ownership and secret handling intact.

## Code

- Do not weaken lint rules (`max-lines` 300, `max-params` 3, `max-depth` 3, sonarjs). Split files and functions instead.
- No legacy code, shims or aliases. Replace code and delete what it replaces. Database upgrades are the one exception.
- A schema change raises `MOXY_SCHEMA.version` and adds a forward-only step in `upgrades`. See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-schema-upgrade).
- Reuse existing helpers. Add an abstraction only when two real callers need it.
- No explanatory comments. Do credit the source of copied or adapted code and ideas.
- Tests never call real models. For a bug fix, write the failing test first.
- Keep docs in line with behavior. Ask before you commit or push.

## Web

- Design dark mode first, then check light. Check mobile as well as desktop, because Moxy is mostly used on a phone.
- Compose shadcn primitives. Do not edit `web/src/components/ui/dropdown-menu.tsx`.
- Use the `cva` `Button` and `Text`, not raw styled elements.
- Type scale: `2xs`, `xs`, `sm`, `base`.
- Radii: `rounded-md` for controls and `rounded-xl` for panels. `rounded-full` and `rounded-none` are also allowed, and `rounded-composer` is only for the composer.
- No arbitrary Tailwind values. Use the scale, or add a token in `web/src/index.css`.

## Names

- Use these terms: orchestrator, worker, engine, model, effort, task, session, prompt turn, stop reason, follow-up, project, note, preference, skill.
- Do not say leader, provider, agent (as a Moxy concept) or family.
- Tool names are `noun_verb` (`task_create`, `worker_start`).
- Statuses are `pending`, `in_progress`, `completed`, `failed`, `cancelled`.
