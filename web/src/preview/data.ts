import type { Snapshot } from '@contracts/api'
import { initialLearnTopics } from './learn'
import { sampleTasks, sampleWorkers } from './tasks'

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
  tasks: sampleTasks,
  completedTaskCount: 0,
  droppedTaskCount: 0,
  workers: sampleWorkers,
  standaloneWorkerCount: 0,
  learnTopics: initialLearnTopics,
  learnHomeRunning: false,
}
