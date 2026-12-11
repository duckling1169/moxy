# Moxy

Moxy gives you one long-running conversation for coding work. You tell the orchestrator what you want. It writes a task and starts workers on the coding CLIs you already have signed in, each in its own git worktree. Then it reviews the work, merges it and tells you how to try it.

I built it to manage work from a phone. The daemon runs on a PC, Tailscale puts it on your tailnet, and you can install the web app on your home screen. Moxy holds no API keys: each engine keeps its own login.

## Features

- **Tasks.** Each task keeps its plan, notes, testing steps, workers and delivery. They survive a restart.
- **Workers in worktrees.** Each worker gets its own `<repo>-worktrees/<name>` checkout on a `moxy/` branch. After a verified merge, Moxy removes the worktree and the branch. The orchestrator briefs each worker with a title, why, task and check, and Moxy builds the worker's prompt from them. The worker page shows the outcome, the turns and the changed files.
- **Engine limits.** Moxy shows the quota left for Claude, Codex and Antigravity, and when each resets. When a turn hits a limit, you can switch engine and retry.
- **Follow-ups.** The orchestrator can set a timer, such as "retry when the limit resets at 15:00".
- **Quiet chat.** Chat shows only Moxy's replies. When an inbox message leaves nothing for you, Moxy replies `[[silent]]`: the reply stays in history but is not shown. Detail you can skip folds under Details.
- **Notes, projects and preferences.** Moxy searches and maintains versioned notes with optional task, project and repository links. It organizes ongoing goals in internal projects. A fresh session loads preferences switched on for startup and lists the titles of the rest. It lists open tasks as one-line pointers, and the orchestrator can retrieve linked notes and search earlier conversation when relevant.
- **Skills.** Built-in skills live in `skills/`. Your own skills live in the `skills` folder of Moxy's data directory, and one with the same name replaces a built-in skill. The orchestrator lists, saves and deletes them with `skill_list`, `skill_save` and `skill_delete`. See [skills/README.md](skills/README.md).
- **Learn.** A topic map with a tutor chat for each topic, scores and spaced reviews. See [docs/learn.md](docs/learn.md).

## Requirements

- Windows 10 or 11, and Node.js 24.11.0 or later.
- Git, with `user.name` and `user.email` set.
- At least one of `claude`, `codex` or `agy` (Antigravity), signed in and on PATH. `agy` must be a real `.exe`, not a `.cmd` shim.
- Tailscale on the PC and the phone, with HTTPS turned on for your tailnet.

Claude runs through [Claw Orchestrator](https://github.com/Enderfga/claw-orchestrator), which `moxy install` installs.

## Install

In a normal (not elevated) PowerShell:

```powershell
git clone https://github.com/duckling1169/moxy.git
cd moxy
npm ci
npm run build
npm link
moxy install
moxy status
```

`moxy install` installs Claw, adds your Tailscale login to `allowedLogins`, publishes Moxy with `tailscale serve` and registers a logon task. If your tailnet's HTTPS root already serves something else, it leaves that alone and prints the command for you to run.

`npm ci` also enables the versioned Git hooks: pre-commit checks staged files and pre-push runs the project checks and a Claude review. Use `--no-verify` to bypass them when needed.

Try it from the PC:

```powershell
moxy say "In C:\Code\my-project, read the README and suggest one small improvement."
```

| Command                          | What it does                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `moxy install`, `moxy uninstall` | Set up or remove the logon task. Uninstall keeps your data.                     |
| `moxy status`                    | Show Moxy, its logon task, Tailscale and Claw.                                  |
| `moxy stop`, `moxy restart`      | Wait until nothing is working, then stop or restart (`--force` skips the wait). |
| `moxy upgrade-claw`              | Install the newest supported Claw and restart.                                  |
| `moxy serve`                     | Run Moxy in this console.                                                       |
| `moxy say <text>`                | Send a message and print the reply.                                             |
| `moxy prune`                     | List leftover worktrees and branches. `--apply` removes them.                   |
| `--home <folder>` or `MOXY_HOME` | Use another data folder instead of `~/.moxy`.                                   |

## On your phone

1. Sign in to Tailscale on the phone.
2. Open the address that `moxy status` reports, such as `https://your-pc.your-tailnet.ts.net/`.
3. Add it to your home screen. On iPhone, open it from there before you turn on notifications in Settings.

Moxy only listens on loopback. Moxy trusts the Tailscale identity only when the request comes from the Tailscale daemon, and only for logins in `allowedLogins`. Notifications show the task title and a link, never code.

## Configuration

Moxy keeps everything in `~/.moxy`: `config.json`, the `moxy.db` database, uploads, the log and two local tokens. Keep the tokens private.

| `config.json` key      | Meaning                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `allowedLogins`        | The Tailscale logins that may use Moxy. If the list is empty, nobody can.                                     |
| `repoFolders`          | The folders Moxy searches for repositories, such as `["C:\\Code"]`. Without it, put the path in your message. |
| `limitsRefreshMinutes` | Minutes between limit checks, 1 to 1440, default 5. `0` turns them off.                                       |

Run `moxy restart` after you edit the file. Moxy uses ports 18796 to 18798 on loopback. Claude's limit check costs a small Haiku turn, so it only runs when you select Recheck.

## Status and limits

Moxy is early, and it is for one user.

- It is built and used on Windows. On other systems, you run `moxy serve` and `tailscale serve` yourself. CI runs the tests on Linux too, but nobody has run the app there.
- Workers run as you and have network access. Codex and Antigravity run with full access, and Claude runs in auto permission mode. A worktree keeps changes apart, but it does not limit what a worker can do. Moxy trusts any program on the PC that can reach loopback.
- Moxy does not warn you when two workers change the same files, and it has no screen to review merges. You give feedback in the conversation.
- Learn scores are a model's judgment, kept in check by server rules.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): code layout, request flow and glossary.
- [CONTRIBUTING.md](CONTRIBUTING.md): setup, checks and how to add an engine or a schema upgrade.
- [AGENTS.md](AGENTS.md): the rules for changing the code.
- [docs/learn.md](docs/learn.md): how Learn works.

## Credits

- [Claw Orchestrator](https://github.com/Enderfga/claw-orchestrator) by Enderfga runs Claude workers.
- The [Agent Client Protocol SDK](https://github.com/agentclientprotocol/typescript-sdk) and `@agentclientprotocol/codex-acp` connect Codex and Antigravity.
- The inbox, timers and preferences follow William Hu's [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents) (Anthropic, 2026).
- Review as an orchestrator turn or a reviewer worker follows [Roo Code](https://docs.roocode.com/features/boomerang-tasks) and [OpenHands](https://www.openhands.dev/blog/20260506-the-verification-stack).
- The web app uses [shadcn/ui](https://ui.shadcn.com), [Lucide](https://lucide.dev), [Mermaid](https://mermaid.js.org) and [Lobe Icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg` 1.104.0, MIT).

## License

[MIT](LICENSE)
