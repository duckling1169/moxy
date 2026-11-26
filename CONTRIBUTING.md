# Contributing

Read [ARCHITECTURE.md](ARCHITECTURE.md) first for the layout, rules and terms. Keep changes focused. Do not refactor unrelated code in the same change.

## Setup

You need Node.js 24.11.0 or later and Git.

```powershell
git clone https://github.com/duckling1169/moxy.git
cd moxy
npm ci
npx playwright install chromium
```

The second command is only needed for `npm run test:web`.

For UI work, run the fake-backed preview. It uses sample data, runs no models and serves at `http://localhost:18799`:

```powershell
npm run web:preview
```

To run the real daemon from source against a throwaway data folder, install Claw first (`moxy install` does this, or `npm install -g "@enderfga/claw-orchestrator@>=7.23.4 <8"`), then:

```powershell
npm run dev -- serve --home C:\Temp\moxy-dev
```

## npm scripts

| Script                    | What it does                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `npm run check`           | Everything below in one run. Run it before you finish a code change.                |
| `npm test`                | Vitest unit tests (`src/**/*.test.ts` and `web/src/**/*.test.ts`).                  |
| `npm run test:web`        | Playwright journeys in `tests/`, desktop and mobile.                                |
| `npm run format`          | Prettier, write.                                                                    |
| `npm run format:check`    | Prettier, check.                                                                    |
| `npm run lint`            | ESLint.                                                                             |
| `npm run knip`            | Unused files, exports and dependencies.                                             |
| `npm run jscpd`           | Duplicate code detector.                                                            |
| `npm run typecheck`       | `tsc` for the backend, then for `web/`.                                             |
| `npm run build`           | Compile the backend to `dist/`, then build the web app to `web/dist/`.              |
| `npm run web:build`       | Build only the web app.                                                             |
| `npm run web:preview`     | Build the web app and preview, then serve the fake-backed preview on port 18799.    |
| `npm run preview:build`   | Build only the isolated preview entry.                                              |
| `npm run preview:publish` | Copy the preview into a served `web/dist`. Takes `-- --static-dir <absolute path>`. |
| `npm run check:bundle`    | Fail if the web entry bundle is over its size budget.                               |
| `npm run lines`           | Print line counts for source, web and tests.                                        |
| `npm run check:workers`   | Live permission check of real engines. Runs real models; see below.                 |
| `npm run dev`             | Run `src/cli.ts` with `tsx`. Pass a command, such as `-- serve`.                    |

## What `npm run check` runs

In order, stopping at the first failure:

1. `format:check`: Prettier (no semicolons, single quotes, width 140).
2. `lint`: ESLint with `typescript-eslint` `strictTypeChecked`, React hooks rules, and:
   - `max-lines` 300 per file (blank lines and comments do not count)
   - `max-params` 3, `max-depth` 3, `no-nested-ternary`
   - `sonarjs/cognitive-complexity` 15, plus no identical functions, collapsible ifs, redundant jumps or redundant booleans
   - the import boundaries in [ARCHITECTURE.md](ARCHITECTURE.md#import-boundaries)
   - `moxy/no-arbitrary-tailwind` for `web/src`
3. `knip`: unused exports, files and dependencies.
4. `jscpd`: duplicate blocks of 8 lines or 70 tokens in `src/` and `web/src/`, with zero tolerance.
5. `typecheck`: backend and web.
6. `npm test`: unit tests.
7. `build`: backend and web.
8. `check:bundle`: the web entry script must stay at or below 1,000,000 bytes.
9. `lines`: prints counts. It does not fail.

CI runs the format, lint, typecheck and build steps, the unit tests on Windows and Linux, and Playwright. See [.github/workflows/ci.yml](.github/workflows/ci.yml).

`npm run test:web` starts `npm run web:preview` itself and runs every spec in `tests/` as a desktop project (1280×800) and a mobile project (Pixel 7). Run it for UI changes. It is not part of `npm run check`.

## Tests

- For a bug fix or behavior change, write or update a focused test first and watch it fail for the right reason. Then make the smallest fix.
- Test what a user or caller can observe, including failures. Do not test prose edits.
- Automated tests never call real models. Use `FakeAdapter` and the helpers in `src/testing/`, the fake ACP agent and fake Claw in `src/engines/adapters/`, and temporary git repos.
- `npm run check:workers [engine...]` is the one deliberate live check. It starts a real worker on each installed engine in a temporary repository and verifies file, terminal and commit permissions. Run it by hand, not in CI.

## Code style

- Self-documenting code. Good names, types and small functions. Do not write explanatory comments. Do credit the source of copied or adapted code, ideas and designs, in a comment at the top of the file or next to the code.
- No legacy code, deprecated paths, compatibility shims or aliases. Replace code and delete what it replaces. The database is the one exception.
- Do not weaken a lint rule to make a change pass. Split the file or function instead.
- Reuse existing helpers. Add an abstraction only when two real callers need it.
- Spawn commands through `src/shared/exec.ts`, never through a shell.
- Keep authentication, worker ownership and secret handling intact.
- Use official interfaces only: Claw HTTP, the ACP and MCP SDKs, the Codex app-server, `agy` headless commands, Claude stream-json, Tailscale identity and OS APIs. No scraping of processes or transcripts, no PTY tricks, no private endpoints, and no reading OAuth tokens from credential files.

### Web

- Dark mode first. Design and check the dark theme, then light. The app follows the system theme by default.
- Compose [shadcn/ui](https://ui.shadcn.com) primitives in application components. Do not edit the upstream primitive in `components/ui/dropdown-menu.tsx`.
- Use the `cva`-based `Button` and `Text` from `components/ui/` instead of styling raw `button` and text elements.
- Type scale: `2xs`, `xs`, `sm`, `base`. `Text` takes the same sizes.
- Two radii: `rounded-md` for controls and `rounded-xl` for panels. `rounded-full` and `rounded-none` are also allowed; `rounded-composer` is reserved for the composer.
- No arbitrary Tailwind values such as `w-[137px]`. Use the scale or add a token in `web/src/index.css`.
- Test mobile as well as desktop. The app is mostly used on a phone.

## Adding an engine

An engine is an entry in `ENGINE_SPECS`. Follow the type errors, because most places that list engines use `Record<Engine, ...>`.

1. `src/contracts/engines.ts`: add the spec with `name`, `bin`, `adapter: { kind, id }` and `permissions` (`auto` or `full`). Add the id to `ORCHESTRATOR_ENGINES` if it can run the orchestrator.
2. Adapter:
   - ACP engine: add its launch command to `ACP_COMMANDS` in `src/engines/adapters/acp/process.ts`. If it has no full-access session mode and asks instead, add its asking mode to `askingFullAccessModes` in `acp/adapter.ts`.
   - Claw engine: add it to `CLAW_ENGINES` in `src/engines/adapters/claw/adapter.ts`.
3. `src/engines/adapters/registry.ts`: check `canRunOrchestrator` for the new engine.
4. Limits: add the engine to `LIMIT_ENGINES` and write its reader in `src/engines/limits/readers.ts`. Add it to `FREE_LIMIT_ENGINES` in `limits/service.ts` only if checking costs no tokens.
5. Web: add its icon to `ICONS` in `web/src/components/engine-icon.tsx`, and sample data in `web/src/preview/data.ts` and `scripts/web-preview.ts`.
6. Tests: add the engine to the model lists in `src/testing/test-moxy.ts`, and cover the new adapter code with the fake ACP agent or fake Claw.
7. Run `npm run check`, then `npm run check:workers <engine>` once by hand.
8. Update the engine lists in [README.md](README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Adding a database schema upgrade

Existing installs must keep their data. Make the change in `src/db/schema.ts`:

1. Change the current schema in `MOXY_SCHEMA.statements` (and the shared `CREATE_*` constants) so a fresh install gets the new shape.
2. Raise `MOXY_SCHEMA.version` by one.
3. Add `upgrades[<new version>]`: the statements that take a version `<new version> - 1` database to the new shape. Look at `UPGRADE_V4_TO_V5` for the pattern: rename the old table, create the new one, copy rows, drop the old one, recreate its indexes.
4. Add a test in `src/db/database.test.ts`. Build a database at the previous version, open it with the new schema, and check that rows are kept, the backup exists, and the result matches a fresh database. The v3 to v4 test is the model.
5. Run `npm run check`.

`Database.open` backs up the old file to `moxy.db.v<old>.bak` before it runs the upgrade, so you do not write backup code. Never edit an upgrade that has shipped.

## Commits

Keep documentation in line with behavior in the same change. Agents working here ask before they commit or push.
