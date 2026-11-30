# Moxy

Moxy is a daemon that gives you one long-running conversation for getting coding work done. You tell the orchestrator what you want. It writes a task, starts workers on the coding CLIs you already have signed in, and each worker codes in its own git worktree. The orchestrator reviews the result, merges it and tells you how to try it.

I built it to manage work from a phone. The daemon runs on a PC, Tailscale puts it on your tailnet, and the web app is installable from the home screen.

Moxy does not hold API keys. Each engine keeps its own login, and Moxy drives the CLI.

## Features

- **Task records.** Each task keeps its plan, notes, testing steps, workers and delivery. Tasks and worker results survive a restart.
- **Workers in worktrees.** A worker in a git repository gets its own `<repo>-worktrees/<name>` checkout on a `moxy/` branch. Moxy merges it with `--no-ff` when the main checkout is clean.
- **Engine limits.** Claude, Codex and Antigravity each have their own quota. Moxy shows what is left and when it resets. When a turn hits a limit, you can switch engine and retry. On Windows, Antigravity quota checks disable the CLI's background updater for that invocation to prevent terminal flashes.
- **Follow-ups.** The orchestrator can set a timer, such as "retry when the limit resets at 15:00", and wakes up when it is due.
- **History search.** The orchestrator can search and re-read earlier conversation instead of keeping it all in context.
- **Project notes and memory.** Each repository has one short project note. Standing instructions and preferences apply to every task.
- **Skills.** Four packaged skills (brainstorming and frontend design) are listed in the orchestrator's prompt. It reads them on demand and passes them to workers. See [skills/README.md](skills/README.md).
- **Mermaid in chat.** Fenced `mermaid` blocks render as diagrams.
- **Learn.** A topic map above a tutor chat. Each topic has its own chat, a 0–100 score from objectives the tutor checks, and spaced reviews. See [docs/learn.md](docs/learn.md).

## Requirements

- Node.js 24.11.0 or later.
- Git, with `user.name` and `user.email` set.
- At least one of these CLIs installed, signed in and on PATH: `claude`, `codex`, `agy` (Antigravity). Claude is the default orchestrator engine.
- Tailscale signed in on the PC and on your phone, with HTTPS enabled for your tailnet.
- Windows 10 or 11 for `moxy install`. See [Status and limits](#status-and-limits).

`agy` has to be a real `.exe` or `.com` on PATH. Moxy launches it directly and does not support `.cmd` shims for that. Claude runs through [Claw Orchestrator](https://github.com/Enderfga/claw-orchestrator), which `moxy install` installs for you.

## Install and first run

Use a normal, non-elevated PowerShell:

```powershell
git clone https://github.com/duckling1169/moxy.git
cd moxy
npm ci
npm run build
npm link
moxy install
moxy status
```

`moxy install` does four things:

1. Installs a supported Claw (`@enderfga/claw-orchestrator` `>=7.23.4 <8`) with `npm install -g` if it is missing.
2. Adds the Tailscale login on this PC to `allowedLogins` in `~/.moxy/config.json`.
3. Publishes Moxy with `tailscale serve`. If the HTTPS root already points somewhere else, it leaves it alone and prints the command to run yourself.
4. Registers a Windows logon task and starts Moxy.

Then send a first message from the PC:

```powershell
moxy say "In C:\Code\my-project, read the README and suggest one small improvement."
```

### Commands

| Command                          | What it does                                                            |
| -------------------------------- | ----------------------------------------------------------------------- |
| `moxy install`                   | Set up Claw, Serve and the logon task, then start Moxy.                 |
| `moxy uninstall`                 | Remove the logon task. Keeps your data, Claw and Serve.                 |
| `moxy status`                    | Show whether Moxy runs, its logon task, Tailscale and Claw.             |
| `moxy stop`, `moxy restart`      | Stop or restart Moxy once nothing is working. `--force` does it anyway. |
| `moxy upgrade-claw`              | Stop Moxy, install the newest supported Claw, start Moxy again.         |
| `moxy serve`                     | Run Moxy in this console instead of the logon task.                     |
| `moxy say <text>`                | Send a message and print the reply.                                     |
| `--home <folder>` or `MOXY_HOME` | Use another data folder instead of `~/.moxy`.                           |

## Using it from a phone

1. Install Tailscale on the phone and sign in to the same tailnet.
2. Open the address `tailscale serve` published for the PC, such as `https://your-pc.your-tailnet.ts.net/`. `moxy status` shows the serve state.
3. Add the page to your home screen.
4. Turn on notifications in Settings on each device that should get them. On iPhone or iPad, open the home-screen app first.

Moxy only listens on loopback. Remote access goes through Tailscale Serve. Moxy accepts the identity header only after the OS identifies the TCP peer as the Tailscale daemon, and the login must appear in `allowedLogins`. If process ownership is unavailable, remote authentication fails. The local CLI uses a bearer token, and web writes are checked against Host and Origin. Notifications carry the task title and a link, not code or output.

## Configuration

Everything lives in `~/.moxy` (or the folder from `--home` or `MOXY_HOME`).

| File or folder             | Holds                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| `config.json`              | Settings, described below.                                         |
| `moxy.db`                  | Conversation, tasks, workers, notes, memory, follow-ups and Learn. |
| `uploads/`                 | Chat attachments.                                                  |
| `limits.json`, `push.json` | Last engine limits and push subscriptions.                         |
| `mcp-token`, `web-token`   | Local bearer tokens. Keep them private.                            |
| `logs/moxy.log`            | The daemon log.                                                    |

`config.json` keys:

| Key                    | Meaning                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowedLogins`        | Tailscale logins that may use Moxy. `moxy install` adds yours when the key is missing. An empty list allows nobody.                         |
| `repoFolders`          | Absolute paths of folders whose repositories Moxy indexes, such as `["C:\\Code"]`. Without it, give Moxy a repository path in your message. |
| `limitsRefreshMinutes` | Minutes between automatic limit checks, 1 to 1440. Default 5. `0` turns them off. Also available in Settings.                               |

Run `moxy restart` after editing the file.

Limit checks read Codex through its app-server and Antigravity through `agy /usage`. Claude is checked with a small Haiku turn with tools off, and only when you select Check on its row.

Moxy uses ports 18798 (web), 18797 (MCP, bearer token) and 18796 (Claw), all on loopback.

## Status and limits

Moxy is early and for one user.

- It is built and used on Windows. `moxy install` and the logon task are Windows-only. Elsewhere you run `moxy serve` yourself, and you publish it with `tailscale serve` yourself. CI runs the unit tests on Windows and Linux, but nobody has run the full app on macOS or Linux.
- Workers run as your user and have network access. Codex and Antigravity workers run with full access, and Claude runs in auto permission mode. A worktree separates changes, not permissions. Anything on the PC that can reach loopback is trusted.
- Moxy removes clean, unlocked worker worktrees and their `moxy/` branches after a verified merge. Worker diffs remain available from the merge commit. Run `moxy prune` to preview cleanup across known repositories or `moxy prune --apply` to clean up eligible leftovers. Moxy retains branches without a verified merge diff. Moxy leaves `.env` files in the original checkout.
- There is no overlap warning when two workers touch the same files, no fresh-worker retry, and no merge or acceptance screen. Feedback happens in the conversation.
- The orchestrator's tools are reachable only by the orchestrator. Attaching an external host is not implemented.
- Learn scores come from a model's judgment of your chat answers, held in check by server rules. Codex and Antigravity tutors cannot have their built-in tools turned off.
- Claw is a separate project. Notification delivery depends on the device and its push service.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): code layout, request flow, rules and glossary.
- [CONTRIBUTING.md](CONTRIBUTING.md): setup, checks, code style, adding an engine or a schema upgrade.
- [AGENTS.md](AGENTS.md): short rules for coding agents working in this repository.
- [docs/learn.md](docs/learn.md): how Learn scores, reviews and tutors.

## Credits

- [Claw Orchestrator](https://github.com/Enderfga/claw-orchestrator) by Enderfga runs Claude workers.
- The [Agent Client Protocol SDK](https://github.com/agentclientprotocol/typescript-sdk) and `@agentclientprotocol/codex-acp` connect Codex and Antigravity.
- The inbox, timers and memory design follows William Hu's [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents) (Anthropic, 2026).
- Review as an orchestrator turn or a reviewer worker follows [Roo Code](https://docs.roocode.com/features/boomerang-tasks) and [OpenHands](https://www.openhands.dev/blog/20260506-the-verification-stack).
- The web app uses [shadcn/ui](https://ui.shadcn.com), [Lucide](https://lucide.dev), [Mermaid](https://mermaid.js.org) and [Lobe Icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg` 1.104.0, MIT).
- Packaged skills and their sources are listed in [skills/README.md](skills/README.md).

## License

[MIT](LICENSE)
