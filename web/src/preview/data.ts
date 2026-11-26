import type { Snapshot } from '@contracts/api'
import { initialLearnTopics } from './learn'

const at = '2026-11-20T12:00:00.000Z'

export const initialSnapshot: Snapshot = {
  revision: 1,
  host: 'Preview samples',
  login: 'Preview · local samples',
  orchestrator: { engine: 'codex', model: 'preview', effort: 'medium' },
  settings: { limitsRefreshMinutes: 5 },
  limits: ['codex', 'claude', 'agy'].map(engine => ({
    engine: engine as 'codex' | 'claude' | 'agy',
    limits: [{ name: 'Sample limit', usedPercent: 22, resetsAt: null, stale: false, observedAt: at }],
    checkedAt: at,
    error: null,
    busy: false,
  })),
  conversation: [
    { role: 'user', inboxId: 1, source: 'sample', text: 'What can I try here?', at, orchestratorTurnId: 1 },
    {
      role: 'orchestrator',
      turn: {
        id: 1,
        engine: 'codex',
        model: 'preview',
        effort: 'medium',
        status: 'completed',
        output:
          'Explore Learn, try the composer, or inspect the sample worker. Everything here stays in this tab and resets on refresh. No workers or builds run in Preview.',
        error: null,
        startedAt: at,
        endedAt: at,
        retried: false,
        recovery: null,
      },
    },
  ],
  conversationCursor: null,
  tasks: [
    {
      id: 'sample-task',
      title: 'Sample feature',
      repoRoot: 'Preview workspace',
      plan: 'Review a sample feature on your phone.',
      notes: 'Illustrative data only.',
      testing: 'No builds run in Preview.',
      status: 'in_progress',
      revision: null,
      howToTry: null,
      supersededBy: null,
      createdAt: at,
      updatedAt: at,
    },
  ],
  completedTaskCount: 0,
  workers: [
    {
      id: 'sample-worker',
      taskId: 'sample-task',
      title: 'Sample worker',
      engine: 'codex',
      model: 'preview',
      effort: 'medium',
      folder: 'Preview workspace',
      cwd: 'Preview workspace',
      repo: null,
      nativeSessionId: null,
      createdAt: at,
      status: 'in_progress',
      turnCount: 1,
      turnStartedAt: at,
    },
  ],
  standaloneWorkerCount: 0,
  learnTopics: initialLearnTopics,
  learnHomeRunning: false,
}
