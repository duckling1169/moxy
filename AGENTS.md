# AGENTS.md

Rules for coding agents working in this repository. Moxy is a TypeScript daemon (`src/`) with a React web app (`web/src/`). Read [ARCHITECTURE.md](ARCHITECTURE.md) for the layout, flow and glossary, and [CONTRIBUTING.md](CONTRIBUTING.md) for the full checks and style.

## Verify

- Focused tests while you work: `npx vitest run <path>`.
- Before you finish a code change: `npm run check` (format, lint, knip, jscpd, typecheck, unit tests, build, bundle budget).
- UI changes: `npm run web:preview` and look at desktop and mobile. Then `npm run test:web`.
- Docs-only changes: `npm run format:check` and check the links.
- Report what you ran. Never say a check passed if it did not run.

## Boundaries

- `src/mcp/` and `src/web/` call services only. No SQL, no `db/`, no stores.
- Other `src/` domain folders never import `mcp/` or `web/`.
- Only `src/engines/adapters/` imports the ACP SDK or the Claw client.
- Spawn commands through `src/shared/exec.ts`, with no shell.
- Do not edit `web/src/components/ui/dropdown-menu.tsx`. Compose shadcn primitives instead.

## Rules

- Do not weaken lint rules (`max-lines` 300, `max-params` 3, `max-depth` 3, sonarjs). Split files and functions instead.
- No legacy code, shims or aliases. Replace code and delete what it replaces.
- A schema change raises `MOXY_SCHEMA.version` and adds a forward-only step in `upgrades`. See CONTRIBUTING.md.
- No explanatory comments. Do credit the source of copied or adapted code and ideas.
- Tests never call real models. Write the failing test first for bug fixes.
- Use official interfaces only. No process or transcript scraping, no private endpoints, no reading OAuth tokens from files.
- Keep authentication, worker ownership and secret handling intact.
- Keep docs in line with behavior. Ask before you commit or push.

## Names

- Use these terms: orchestrator, worker, engine, model, effort, task, session, prompt turn, stop reason, follow-up, project note, memory, skill.
- Do not say leader, provider, agent (as a Moxy concept) or family.
- Tool names are `noun_verb` (`task_create`, `worker_start`).
- Statuses are `pending`, `in_progress`, `completed`, `failed`, `cancelled`.
- Web: type scale `2xs`/`xs`/`sm`/`base`, two radii (`rounded-md`, `rounded-xl`), no arbitrary Tailwind values, `cva` `Button` and `Text`.
