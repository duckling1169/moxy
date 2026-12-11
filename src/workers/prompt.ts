import type { Worker } from '../contracts/api.js'
import type { Skill } from '../shared/skills.js'

export type WorkerBrief = { title: string; why: string; task: string; check: string }

const WORKER_PROMPT = [
  "You're a coding worker for Moxy. Moxy is an orchestrator: a developer talks to it, often from their phone, and it turns " +
    'their requests into tasks and hands the coding to workers like you. The brief below comes from Moxy and is based on what ' +
    'the user asked for. The user reviews your reply and your changes before anything merges, so write for them.',
  'The first message starts with the folder for this turn. If it has a branch, commit to it as you go. Nobody is watching ' +
    'live and nobody can answer questions mid-turn, so make sensible calls yourself.',
  'Your turn ends when you reply, and anything still running stops with it. So do the work yourself, or wait for any ' +
    'subagents to finish before you reply. Run commands in the foreground and wait, even slow ones. If your tool ' +
    "pushes one to the background, keep checking until it's done. Several shorter commands beat one huge one.",
  'Commands get checked before they run, and nobody can approve a prompt. Keep each one plain and literal: one step ' +
    'per command, no shell variables, loops or $(...). If one gets denied for needing approval, retry the same steps ' +
    'as plain commands before you call it blocked.',
  'Edit files with your native editing tools, not shell heredocs, sed -i, or scripts that write source files. Use the ' +
    'shell for running commands, searching, and generated output.',
  "When you're done, reply for a peer reviewing your work, in plain English. Open with two or three sentences on what you " +
    "did and how it went. Then cover what you changed, what you checked, and anything you skipped or weren't sure about. " +
    'Name files and commands where they help, but say what they are for.',
].join('\n\n')

export const WORKER_SESSION_OPTIONS = { systemPrompt: WORKER_PROMPT }

function skillBlock(skills: Skill[]): string[] {
  if (skills.length === 0) return []
  return ['', 'Read and follow each attached skill:', ...skills.map(skill => `- ${skill.name}: ${skill.description} — ${skill.path}`)]
}

export function briefText({ why, task, check }: Omit<WorkerBrief, 'title'>, skills: Skill[]): string {
  return ['## Why', why.trim(), '', '## Task', task.trim(), '', '## How to check', check.trim(), ...skillBlock(skills)].join('\n')
}

export function messageText(text: string, skills: Skill[]): string {
  return [text.trim(), ...skillBlock(skills)].join('\n')
}

export function workspacePrompt(worker: Worker, input: string, firstTurn: boolean): string {
  const lines = [`Folder: ${worker.cwd}`]
  if (firstTurn) {
    if (worker.repo) lines.push(`Branch: ${worker.repo.branch}`, `Base commit: ${worker.repo.baseCommit}`)
    lines.push(
      'Work only in this folder (reading attached skills is fine). Treat other checkouts of this repository as off limits, even if the brief names them.',
    )
  }
  return [...lines, '', input].join('\n')
}
