import type { MessageAttachment } from './attachments.js'
import type { Engine, ModelChoice } from './engines.js'
import type { LearnTopic } from './learn.js'
import type { MessageReferences } from './mentions.js'
import type { NoteReference, Project } from './recall.js'

export type { ModelChoice }

export type StopReason = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled'

export type TaskStatus = 'in_progress' | 'on_hold' | 'completed' | 'dropped'

export type ClosedTaskStatus = 'completed' | 'dropped'

export type Task = {
  id: string
  title: string
  repoRoot: string | null
  plan: string
  testing: string
  status: TaskStatus
  revision: string | null
  howToTry: string | null
  statusReason: string | null
  replacedBy: string | null
  waitingOn: string | null
  createdAt: string
  updatedAt: string
}

export type MergeStatus = 'in_progress' | 'completed' | 'failed' | 'cancelled'

export type Merge = {
  id: number
  taskId: string
  workerId: string
  repoRoot: string
  branch: string
  status: MergeStatus
  revision: string | null
  error: string | null
  startedAt: string
  endedAt: string | null
}

export type TurnStatus = 'in_progress' | 'completed' | 'failed' | 'cancelled'

type WorkerRepo = { root: string; branch: string; base: string; baseCommit: string }

export type Worker = {
  id: string
  taskId: string | null
  title: string
  why: string
  engine: Engine
  model: string | null
  effort: string | null
  folder: string
  cwd: string
  repo: WorkerRepo | null
  nativeSessionId: string | null
  createdAt: string
  status: TurnStatus
  turnCount: number
  turnStartedAt: string
  endedAt?: string | null
  limited?: boolean
}

export type WorkerStep = { text: string; at: string }

export type WorkerActivity = { step: WorkerStep | null; changedFiles: string[]; checkedAt: string }

export type TurnFields = {
  model: string | null
  effort: string | null
  status: TurnStatus
  output: string | null
  error: string | null
  startedAt: string
  endedAt: string | null
}

export type TurnSender = 'moxy' | 'user'

export type ToolStep = { title: string; status: string }
export type TurnDiagnostics = {
  endedBy?: 'engine' | 'redirect'
  stopReason: StopReason | null
  toolStepCount: number
  toolSteps: ToolStep[]
  warnings: string[]
  delivery?: { commitsAhead: number; uncommittedFiles: string[] }
}
export type Turn = TurnFields & { diagnostics?: TurnDiagnostics; number: number; input: string; sender: TurnSender }

export type FileChange = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'type-changed' | 'unmerged' | 'unknown'
  added: number | null
  removed: number | null
  binary: boolean | null
  skipped: string | null
}

export type WorktreeDiff = { files: FileChange[]; patch: string; truncated: boolean }

export type Recovery = { engine: Engine; resetsAt: string | null; suggested: ModelChoice | null; reason: string }

export type OrchestratorTurn = TurnFields & {
  progress?: string[]
  attachments?: MessageAttachment[]
  id: number
  engine: Engine
  retried: boolean
  recovery: Recovery | null
  suggestion?: string | null
}

export type MemoryKind = 'preference' | 'note'
export type MemoryAction = 'created' | 'updated' | 'deleted' | 'restored'

export type PreferenceEvent = {
  role: 'event'
  id: number
  action: MemoryAction
  preferenceId: number
  name: string
  revision: number
  text: string
  at: string
}

export type Message =
  | {
      role: 'user'
      inboxId: number
      source: string
      text: string
      attachments?: MessageAttachment[]
      skills?: MessageReferences['skills']
      mentions?: MessageReferences['mentions']
      at: string
      orchestratorTurnId: number | null
    }
  | { role: 'orchestrator'; turn: OrchestratorTurn }
  | PreferenceEvent

export type Limit = { name: string; usedPercent: number; resetsAt: string | null; stale: boolean; observedAt: string | null }

export type EngineLimits = {
  engine: Engine
  limits: Limit[]
  checkedAt: string | null
  error: string | null
  temporary?: boolean
  busy: boolean
}

export type ModelOption = { id: string; label: string; efforts: string[]; isDefault: boolean }

export type EngineModels = { engine: Engine; models: ModelOption[]; error: string | null }

export type MoxySettings = { limitsRefreshMinutes: number }

export type ConversationPage = {
  entries: Message[]
  cursor: string | null
}

export type TaskPage = {
  tasks: Task[]
  workers: Worker[]
  cursor: string | null
}

export type WorkerPage = {
  workers: Worker[]
  cursor: string | null
}

export type Snapshot = {
  revision: number
  login: string
  host: string
  orchestrator: ModelChoice
  settings: MoxySettings
  limits: EngineLimits[]
  conversation: Message[]
  conversationCursor: string | null
  tasks: Task[]
  completedTaskCount: number
  droppedTaskCount: number
  workers: Worker[]
  standaloneWorkerCount: number
  learnTopics: LearnTopic[]
  learnHomeRunning: boolean
}

export type StateDelta = {
  prevRevision: number
  revision: number
  orchestrator?: ModelChoice
  settings?: MoxySettings
  limits?: EngineLimits[]
  messages?: Message[]
  removedMessages?: string[]
  tasks?: Task[]
  removedTasks?: string[]
  completedTaskCount?: number
  droppedTaskCount?: number
  workers?: Worker[]
  removedWorkers?: string[]
  standaloneWorkerCount?: number
  learnTopics?: LearnTopic[]
  removedLearnTopics?: string[]
  learnHomeRunning?: boolean
}

export type TaskDetail = {
  task: Task
  workers: Worker[]
  merges: Merge[]
  noteRefs: NoteReference[]
  noteRefsNextOffset: number | null
  projects: Project[]
  repoRoots: string[]
}

export type WorkerDetail = { worker: Worker; turns: Turn[] }

export type WorkerChanges = { diff: WorktreeDiff | null; fetchedAt: string }

export type PostedMessage = { source: string; received: boolean }
