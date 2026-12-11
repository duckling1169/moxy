import { expect, it } from 'vitest'
import type { Worker } from '../contracts/api.js'
import type { Skill } from '../shared/skills.js'
import { briefText, messageText, workspacePrompt } from './prompt.js'

const fields = {
  why: 'The user wants Needs you shown on tasks.',
  task: 'Add the flag in src/tasks/store.ts.',
  check: 'Run npm run check.',
}
const skills: Skill[] = [
  { name: 'audit', description: 'Audit a change', path: '/skills/audit/SKILL.md', source: 'built-in' },
  { name: 'plan', description: 'Plan the work', path: '/skills/plan/SKILL.md', source: 'user' },
]
const repoWorker = {
  cwd: '/work/moxy-abc',
  repo: { root: '/work/moxy', branch: 'moxy/claude-needs-you-abc', base: 'main', baseCommit: 'abc123' },
} as Worker
const folderWorker = { cwd: '/work/notes', repo: null } as Worker

const SAFETY =
  'Work only in this folder (reading attached skills is fine). Treat other checkouts of this repository as off limits, even if the brief names them.'

it('builds the first turn for a repo worker with skills', () => {
  expect(workspacePrompt(repoWorker, briefText(fields, skills), true)).toBe(
    [
      'Folder: /work/moxy-abc',
      'Branch: moxy/claude-needs-you-abc',
      'Base commit: abc123',
      SAFETY,
      '',
      '## Why',
      'The user wants Needs you shown on tasks.',
      '',
      '## Task',
      'Add the flag in src/tasks/store.ts.',
      '',
      '## How to check',
      'Run npm run check.',
      '',
      'Read and follow each attached skill:',
      '- audit: Audit a change — /skills/audit/SKILL.md',
      '- plan: Plan the work — /skills/plan/SKILL.md',
    ].join('\n'),
  )
})

it('omits the skills line when none are attached', () => {
  expect(workspacePrompt(repoWorker, briefText(fields, []), true).endsWith('## How to check\nRun npm run check.')).toBe(true)
})

it('leaves out Branch and Base commit for a folder that is not a repo', () => {
  expect(workspacePrompt(folderWorker, briefText(fields, []), true)).toBe(
    ['Folder: /work/notes', SAFETY, '', '## Why', fields.why, '', '## Task', fields.task, '', '## How to check', fields.check].join('\n'),
  )
})

it('builds a later turn with only the folder, the message and its skills', () => {
  expect(workspacePrompt(repoWorker, messageText('  Also fix the tests.  ', []), false)).toBe(
    'Folder: /work/moxy-abc\n\nAlso fix the tests.',
  )
  expect(workspacePrompt(folderWorker, messageText('Try again.', skills.slice(0, 1)), false)).toBe(
    'Folder: /work/notes\n\nTry again.\n\nRead and follow each attached skill:\n- audit: Audit a change — /skills/audit/SKILL.md',
  )
})
