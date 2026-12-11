import type { Merge, Task, TaskStatus, TurnStatus, Worker } from '@contracts/api'

import { NOTES, PLAN, TESTING } from './task-text'

const WORKSPACE = 'Preview workspace'
const NOW = Date.now()
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

type WorkerSeed = {
  id: string
  title: string
  engine: Worker['engine']
  model: string
  effort: string
  status: TurnStatus
  started: number
  ended?: number
  turns?: number
  limited?: boolean
  why?: string
  branch?: string
}

function worker(taskId: string, seed: WorkerSeed): Worker {
  return {
    id: seed.id,
    taskId,
    title: seed.title,
    why: seed.why ?? `Sample work: ${seed.title}.`,
    engine: seed.engine,
    model: seed.model,
    effort: seed.effort,
    folder: WORKSPACE,
    cwd: WORKSPACE,
    repo: seed.branch ? { root: WORKSPACE, branch: seed.branch, base: 'main', baseCommit: '3f9a1c7b2d4' } : null,
    nativeSessionId: null,
    createdAt: ago(seed.started),
    status: seed.status,
    turnCount: seed.turns ?? 1,
    turnStartedAt: ago(seed.started),
    ...(seed.ended === undefined ? {} : { endedAt: ago(seed.ended) }),
    ...(seed.limited ? { limited: true } : {}),
  }
}

type TaskSeed = {
  id: string
  title: string
  status: TaskStatus
  waitingOn?: string
  statusReason?: string
  replacedBy?: string
  updated: number
  plan?: string
  notes?: string
  testing?: string
  howToTry?: string
  revision?: string
}

function task(seed: TaskSeed): Task {
  return {
    id: seed.id,
    title: seed.title,
    repoRoot: WORKSPACE,
    plan: seed.plan ?? 'Short sample plan.',
    notes: seed.notes ?? 'Short sample notes.',
    testing: seed.testing ?? 'Run the unit tests.',
    status: seed.status,
    statusReason: seed.statusReason ?? null,
    replacedBy: seed.replacedBy ?? null,
    waitingOn: seed.waitingOn ?? null,
    revision: seed.revision ?? null,
    howToTry: seed.howToTry ?? null,
    createdAt: ago(seed.updated + 600),
    updatedAt: ago(seed.updated),
  }
}

export const sampleTasks: Task[] = [
  task({
    id: 'sample-task',
    title: 'Sample feature: reorder saved routes',
    status: 'in_progress',
    updated: 1,
    plan: PLAN,
    notes: NOTES,
    testing: TESTING,
  }),
  task({
    id: 'sample-review',
    title: 'Sample review: confirm the new onboarding copy',
    status: 'in_progress',
    waitingOn: 'Your OK on the new onboarding copy',
    updated: 40,
  }),
  task({
    id: 'sample-failed',
    title: 'Sample fix: broken date picker on small screens',
    status: 'in_progress',
    waitingOn: 'Which date format to show',
    updated: 90,
  }),
  task({ id: 'sample-paused', title: 'Sample refactor: split the settings screen', status: 'in_progress', updated: 25 }),
  task({
    id: 'sample-hold',
    title: 'Sample idea: offline map tiles',
    status: 'on_hold',
    statusReason: 'Waiting for the map vendor contract',
    updated: 2000,
  }),
  task({
    id: 'sample-done',
    title: 'Sample polish: dark mode contrast pass',
    status: 'completed',
    updated: 300,
    howToTry: 'Open **Settings**, choose **Dark**, then check the saved routes list.',
    revision: '9f3c2ab4e1d0',
  }),
  task({
    id: 'sample-dropped',
    title: 'Sample experiment: animated route preview',
    status: 'dropped',
    statusReason: 'Replaced by a simpler static preview',
    replacedBy: 'sample-task',
    updated: 4000,
  }),
]

const SEEDS: Record<string, WorkerSeed[]> = {
  'sample-task': [
    {
      id: 'sample-worker',
      title: 'Add keyboard reordering and live announcements',
      engine: 'codex',
      model: 'preview',
      effort: 'medium',
      status: 'in_progress',
      started: 6,
      turns: 4,
      branch: 'moxy/codex-add-keyboard-reordering-and-live-announcements-4a1f09c2',
      why: 'The user wants saved routes to be reordered from the keyboard, with screen reader announcements. Drag and drop alone locks out keyboard users.',
    },
    {
      id: 'sample-sync',
      title: 'Sync the saved route order to the server',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'high',
      status: 'completed',
      started: 70,
      ended: 38,
      turns: 2,
      branch: 'moxy/claude-sync-the-saved-route-order-to-the-server-9c3e7b10',
      why: 'Saved route order only lives in the browser, so it resets on another device. The user wants it stored on the server.',
    },
    {
      id: 'sample-layout',
      title: 'Fix saved route row height on narrow screens',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'high',
      status: 'completed',
      started: 180,
      ended: 120,
    },
    {
      id: 'sample-flaky',
      title: 'Stabilise the reorder end-to-end test',
      engine: 'agy',
      model: 'preview-flash',
      effort: 'low',
      status: 'failed',
      started: 260,
      ended: 240,
      turns: 2,
      branch: 'moxy/agy-stabilise-the-reorder-end-to-end-test-71d0a5e8',
      why: 'The reorder end-to-end test fails about one run in five. The user wants it stable before more reorder work lands.',
    },
    {
      id: 'sample-restart',
      title: 'Restart: drag handle with touch support',
      engine: 'codex',
      model: 'preview',
      effort: 'high',
      status: 'cancelled',
      started: 400,
      ended: 390,
    },
    {
      id: 'sample-first',
      title: 'Drag handle and local ordering',
      engine: 'codex',
      model: 'preview',
      effort: 'medium',
      status: 'completed',
      started: 600,
      ended: 520,
    },
  ],
  'sample-review': [
    {
      id: 'review-copy',
      title: 'Rewrite the onboarding copy',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'medium',
      status: 'completed',
      started: 90,
      ended: 45,
    },
  ],
  'sample-failed': [
    {
      id: 'failed-fix',
      title: 'Fix the date picker overflow',
      engine: 'codex',
      model: 'preview',
      effort: 'high',
      status: 'failed',
      started: 120,
      ended: 95,
    },
    {
      id: 'failed-first',
      title: 'Reproduce the date picker overflow',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'medium',
      status: 'completed',
      started: 200,
      ended: 150,
    },
  ],
  'sample-paused': [
    {
      id: 'paused-split',
      title: 'Split settings into separate screens',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'high',
      status: 'failed',
      started: 60,
      ended: 25,
      limited: true,
    },
  ],
  'sample-hold': [
    {
      id: 'hold-tiles',
      title: 'Prototype offline tile cache',
      engine: 'codex',
      model: 'preview',
      effort: 'medium',
      status: 'completed',
      started: 2100,
      ended: 2000,
    },
  ],
  'sample-done': [
    {
      id: 'done-contrast',
      title: 'Raise dark mode text contrast',
      engine: 'codex',
      model: 'preview',
      effort: 'medium',
      status: 'completed',
      started: 400,
      ended: 300,
    },
  ],
  'sample-dropped': [
    {
      id: 'dropped-anim',
      title: 'Animate the route preview',
      engine: 'agy',
      model: 'preview-flash',
      effort: 'low',
      status: 'cancelled',
      started: 4100,
      ended: 4000,
    },
  ],
}

export const sampleWorkers: Worker[] = Object.entries(SEEDS).flatMap(([taskId, seeds]) => seeds.map(seed => worker(taskId, seed)))

function merge([id, workerId, revision, ended]: [number, string, string, number]): Merge {
  return {
    id,
    taskId: 'sample-task',
    workerId,
    repoRoot: WORKSPACE,
    branch: `moxy/${workerId}`,
    status: 'completed',
    revision,
    error: null,
    startedAt: ago(ended + 1),
    endedAt: ago(ended),
  }
}

export const sampleMerges: Merge[] = [
  [1, 'sample-first', '5e56498d3a1', 515],
  [2, 'sample-first', 'b7a09c24f10', 500],
  [3, 'sample-layout', '1c4de8a9b2f', 115],
  [4, 'sample-sync', 'e03b6fd7a5c', 36],
].map(row => merge(row as [number, string, string, number]))

export const sampleSteps: Record<string, string> = {
  'sample-worker': 'Run the reorder tests',
}
