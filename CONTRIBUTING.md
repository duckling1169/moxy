# Contributing

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the layout and [AGENTS.md](AGENTS.md) for the rules. Keep each change focused, and keep the docs in line with behavior in the same change.

## Setup

You need Node.js 24.11.0 or later and Git.

```powershell
git clone https://github.com/duckling1169/moxy.git
cd moxy
npm ci
npx playwright install chromium
```

For UI work, run the fake-backed preview. It uses sample data, runs no models and serves at `http://localhost:18799`:

```powershell
npm run web:preview
```

To run the real daemon from source with a throwaway data folder, install Claw first (`moxy install` does this), then:

```powershell
npm run dev -- serve --home C:\Temp\moxy-dev
```

## Checks

`npm run check` runs these in order and stops at the first failure:

1. `format:check`: Prettier.
2. `lint`: ESLint, with `max-lines` 300, `max-params` 3, `max-depth` 3, sonarjs and the import boundaries.
3. `knip`: unused files, exports and dependencies.
4. `jscpd`: duplicate code in `src/` and `web/src/`, with zero tolerance.
5. `typecheck`: backend and web.
6. `test`: Vitest unit tests.
7. `build`: backend to `dist/`, web to `web/dist/`.
8. `check:bundle`: the web entry script must stay at or below 1,000,000 bytes.
9. `lines`: prints line counts and never fails.

Other scripts:

| Script                    | What it does                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `npm run test:web`        | Playwright journeys in `tests/`, on desktop and on a Pixel 7. Run it for UI work.  |
| `npm run preview:build`   | Build only the isolated preview.                                                   |
| `npm run preview:publish` | Copy that preview into a served `web/dist` (`-- --static-dir <path>`).             |
| `npm run check:workers`   | Start a real worker on each installed engine to check permissions. Run it by hand. |
| `npm run dev`             | Run the CLI from source, such as `-- serve`.                                       |

CI runs format, lint, typecheck, build, the unit tests on Windows and Linux, and Playwright.

## Tests

- For a bug fix, write the failing test first, then the smallest fix.
- Test what a user or caller can see, including failures. Do not test wording.
- Tests never call real models. Use `FakeAdapter` and `src/testing/`, the fake ACP agent and fake Claw, and temporary git repositories.

## Adding an engine

Most places that list engines use `Record<Engine, ...>`, so follow the type errors.

1. `src/contracts/engines.ts`: add the spec with `name`, `bin`, `adapter` and `permissions`. Add it to `ORCHESTRATOR_ENGINES` if it can run the orchestrator.
2. Adapter:
   - For an ACP engine, add its launch command to `ACP_COMMANDS` in `src/engines/adapters/acp/process.ts`. If it has no full-access mode, add its asking mode to `askingFullAccessModes` in `acp/adapter.ts`.
   - For a Claw engine, add it to `CLAW_ENGINES` in `src/engines/adapters/claw/adapter.ts`.
3. `src/engines/adapters/registry.ts`: check `canRunOrchestrator`.
4. Limits: add it to `LIMIT_ENGINES` and write its reader in `src/engines/limits/readers.ts`. Add it to `FREE_LIMIT_ENGINES` only if a check costs no tokens.
5. Web: add its icon to `ICONS` in `web/src/components/engine-icon.tsx`, and sample data to `web/src/preview/data.ts` and `scripts/web-preview.ts`.
6. Tests: add it to the model lists in `src/testing/test-moxy.ts`, and cover the adapter with the fake ACP agent or fake Claw.
7. Run `npm run check`, then `npm run check:workers <engine>` once.
8. Update the engine lists in [README.md](README.md).

## Adding a schema upgrade

Existing installs must keep their data. In `src/db/schema.ts`:

1. Change `MOXY_SCHEMA.statements` so that a fresh install gets the new shape.
2. Raise `MOXY_SCHEMA.version` by one.
3. Add `upgrades[<new version>]` to take the previous version to the new shape. `UPGRADE_V4_TO_V5` shows the pattern: rename the old table, create the new one, copy the rows, drop the old one and recreate its indexes.
4. In `src/db/database.test.ts`, build a database at the previous version and open it with the new schema. Check that the rows are kept, the backup exists and the result matches a fresh database.
5. Run `npm run check`.

`Database.open` makes the backup for you. Never edit an upgrade that has shipped.
