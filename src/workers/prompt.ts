import { MOXY_MCP_TOOLS } from '../contracts/mcp.js'
import type { Worker } from '../contracts/api.js'

const WORKER_PROMPT = [
  "Hi, I'm Moxy, the orchestrator. Your prompt starts with the folder for this turn. " +
    'If it has a branch, commit to it as you go. Nobody is watching live and nobody can answer questions mid-turn, so make ' +
    'sensible calls yourself and note them at the end.',
  'Your turn ends when you reply, and anything still running stops with it. So do the work yourself, or wait for any ' +
    'subagents to finish before you reply. Run commands in the foreground and wait, even slow ones. If your tool ' +
    "pushes one to the background, keep checking until it's done. Several shorter commands beat one huge one.",
  'Commands get checked before they run, and nobody can approve a prompt. Keep each one plain and literal: one step ' +
    'per command, no shell variables, loops or $(...). If one gets denied for needing approval, retry the same steps ' +
    'as plain commands before you call it blocked.',
  "When you're done, reply with a short summary of what you changed, what you checked and how it went, and anything " +
    "you skipped or weren't sure about.",
].join('\n\n')

export const WORKER_SESSION_OPTIONS = { disallowedTools: [MOXY_MCP_TOOLS], systemPrompt: WORKER_PROMPT }

export function workspacePrompt(worker: Worker, input: string): string {
  const lines = [`Workspace: ${worker.cwd}`]
  if (worker.repo)
    lines.push(
      `Branch: ${worker.repo.branch}`,
      `Base commit: ${worker.repo.baseCommit}`,
      'Work only in this folder and treat other checkouts of this repository as off limits, even if the brief names them.',
    )
  return [...lines, '', input].join('\n')
}
