import type { EngineLimits, ModelChoice } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import { engineSpec, isOrchestratorEngine } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import type * as Learn from '../contracts/learn.js'
import type { LearnChatState } from '../contracts/learn.js'
import { MOXY_MCP_TOOLS } from '../contracts/mcp.js'
import { LEARN_ALLOWED_TOOLS, LEARN_DISALLOWED_TOOLS } from '../engines/adapters/adapter.js'
import type { AdapterSession, EngineAdapters, McpEndpoint, SessionOptions } from '../engines/adapters/adapter.js'
import { LEARN_SESSION_PREFIX } from '../engines/adapters/registry.js'
import { recoveryFor } from '../engines/recovery.js'
import { renderUserMessage, withContext } from '../orchestrator/inbox.js'
import { settlesWithin } from '../shared/deadline.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import { learnHandoffContext, learnHomePrompt, learnTopicPrompt } from './prompt.js'
import { checkQuickCheckScope } from './scoring.js'
import { scopeForTopic } from './store.js'
import type { LearnStore } from './store.js'
import type { SimilarTopicMatch } from './topic-index.js'

const MAX_LEARN_TOPIC_BATCH = 8
export const MAX_LEARN_SESSION_TURNS = 20
export const LEARN_TOPIC_NOTE_LIMIT = 2000

const DEFAULT_LEARN_TURN_TIMEOUT_MS = 60 * 60_000
const CLOSE_TIMEOUT_MS = 5000

export type { LearnChatState }

export type LearnReconciliation = { interruptedTurns: Learn.LearnTurn[]; orphanedSessions: string[] }

export type LearnServiceOptions = {
  store: LearnStore
  adapters: Pick<EngineAdapters, 'forEngine' | 'reconcileSessions'>
  mcp: McpEndpoint | (() => McpEndpoint)
  cwd: string
  modelChoice: () => ModelChoice
  configureModel?: (choice: ModelChoice) => void
  timeoutMs?: number
  log: Log
  limits?: () => EngineLimits[]
  available?: (engine: Engine) => boolean
  onTurnEnded?: (turn: Learn.LearnTurn) => void
}

export function topicIdForScope(scope: Learn.LearnScope): string | null {
  if (scope === 'home') return null
  if (!scope.startsWith('topic:') || scope.length <= 'topic:'.length) throw new Error(`Invalid learn scope "${scope}"`)
  return scope.slice('topic:'.length)
}

function learnMcpUrl(baseUrl: string, scope: Learn.LearnScope): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  return scope === 'home' ? `${trimmed}/home` : `${trimmed}/topic/${scope.slice('topic:'.length)}`
}

export class LearnService {
  private readonly inFlight = new Map<Learn.LearnScope, Promise<void>>()
  private readonly sessions = new Map<Learn.LearnScope, AdapterSession>()
  private closed = false

  constructor(private readonly options: LearnServiceOptions) {}

  private get store(): LearnStore {
    return this.options.store
  }

  listTopics = (): Learn.LearnTopic[] => this.store.listTopics()
  homeRunning = (): boolean => this.store.homeRunning()
  referencedUploadIds = (): Set<string> => this.store.referencedUploadIds()
  topicIndex = (): Learn.LearnTopicIndexEntry[] => this.store.topicIndex()
  searchSimilarTopics = (query: string, limit = 5): SimilarTopicMatch<Learn.LearnTopic>[] => this.store.searchSimilarTopics(query, limit)
  getTopic = (id: string): Learn.LearnTopic | null => this.store.getTopic(id)
  mustGetTopic = (id: string): Learn.LearnTopic => this.store.mustGetTopic(id)
  createTopic = (input: Learn.NewLearnTopic): Learn.LearnTopic => this.store.createTopic(input)

  getTopicDetail(topicId: string): { topic: Learn.LearnTopic; objectives: Learn.LearnObjective[]; events: Learn.LearnObjectiveEvent[] } {
    const topic = this.store.mustGetTopic(topicId)
    return { topic, objectives: this.store.objectives(topicId), events: this.store.objectiveEvents(topicId, 20) }
  }

  createTopics(inputs: readonly Learn.NewLearnTopic[]): Learn.LearnTopic[] {
    if (inputs.length === 0 || inputs.length > MAX_LEARN_TOPIC_BATCH) {
      throw new Error(`topic_create accepts between 1 and ${MAX_LEARN_TOPIC_BATCH} topics per call (received ${inputs.length}).`)
    }
    return inputs.map(input => this.store.createTopic(input))
  }

  createEdge(sourceId: string, targetId: string, kind: Learn.LearnEdgeKind): Learn.LearnTopic {
    this.store.createEdge(sourceId, targetId, kind)
    return this.store.mustGetTopic(sourceId)
  }

  deleteEdge(sourceId: string, targetId: string, kind: Learn.LearnEdgeKind): { deleted: boolean; topic: Learn.LearnTopic } {
    return { deleted: this.store.deleteEdge(sourceId, targetId, kind), topic: this.store.mustGetTopic(sourceId) }
  }

  setObjectives(
    topicId: string,
    drafts: readonly Learn.LearnObjectiveDraft[],
  ): { topic: Learn.LearnTopic; objectives: Learn.LearnObjective[] } {
    const objectives = this.store.setObjectives(topicId, drafts)
    return { topic: this.store.mustGetTopic(topicId), objectives }
  }

  updateObjective(
    scope: Learn.LearnScope,
    input: { objectiveId: number; state: Learn.LearnObjectiveState; quote: string; rationale: string; quickCheck?: boolean },
  ) {
    const chatTopicId = topicIdForScope(scope)
    const activeTurn = this.runningTurn(chatTopicId)
    if (!activeTurn) throw new Error('Cannot update an objective when no turn is in progress for this chat.')
    if (input.quickCheck) {
      const objective = this.store.getObjective(input.objectiveId)
      if (!objective) throw new Error(`unknown learn objective ${input.objectiveId}`)
      const prerequisitesByTopic = new Map(this.store.listTopics().map(topic => [topic.id, topic.prerequisites]))
      const verdict = checkQuickCheckScope({ chatTopicId, objectiveTopicId: objective.topicId, prerequisitesByTopic })
      if (!verdict.ok) throw new Error(verdict.error)
    }
    return this.store.updateObjective({ ...input, turnId: activeTurn.id, userMessage: activeTurn.input })
  }

  updateTopicNotes(topicId: string, notes: string): Learn.LearnTopic {
    if (notes.length > LEARN_TOPIC_NOTE_LIMIT) {
      throw new Error(`Topic notes cannot exceed ${LEARN_TOPIC_NOTE_LIMIT} characters (received ${notes.length}).`)
    }
    return this.store.updateTopic(topicId, { notes })
  }

  chat(scope: Learn.LearnScope): LearnChatState {
    const topicId = topicIdForScope(scope)
    if (topicId === null) {
      return { topic: null, objectives: [], entries: this.store.messages(null), running: this.store.homeRunning(), history: [] }
    }
    const topic = this.store.mustGetTopic(topicId)
    return {
      topic,
      objectives: this.store.objectives(topicId),
      entries: this.store.messages(topicId),
      running: topic.running,
      history: this.store.objectiveEvents(topicId),
    }
  }

  sendMessage(
    scope: Learn.LearnScope,
    input: { text: string; id: string; attachments?: readonly MessageAttachment[] },
  ): { source: string; received: boolean; turn: Learn.LearnTurn } {
    if (this.closed) throw new Error('Learn service is closed')
    const topicId = topicIdForScope(scope)
    if (topicId !== null) this.store.mustGetTopic(topicId)
    const text = input.text.trim()
    const attachments = input.attachments ?? []
    if (!text && attachments.length === 0) throw new Error('message is empty')
    const source = `user:${input.id}`
    const { turn, created } = this.store.startTurn({
      ...this.options.modelChoice(),
      topicId,
      source,
      input: text,
      ...(attachments.length ? { attachments } : {}),
    })
    if (created) this.runInBackground(scope, turn)
    return { source, received: created, turn }
  }

  async stop(scope: Learn.LearnScope): Promise<boolean> {
    const stopped = this.store.stopRunningTurn(topicIdForScope(scope), 'Stopped by the user')
    if (!stopped) return false
    await this.sessions
      .get(scope)
      ?.cancel()
      .catch(() => undefined)
    return true
  }

  retry(scope: Learn.LearnScope, turnId: number, choice?: ModelChoice): Learn.LearnTurn {
    if (this.closed) throw new Error('Learn service is closed')
    const topicId = topicIdForScope(scope)
    if (topicId !== null) this.store.mustGetTopic(topicId)
    if (!this.store.turns(topicId).some(turn => turn.id === turnId)) throw new Error(`unknown learn turn ${turnId}`)
    if (choice) this.options.configureModel?.(choice)
    const retried = this.store.retryTurn(turnId, choice ?? this.options.modelChoice())
    this.runInBackground(scopeForTopic(retried.topicId), retried)
    return retried
  }

  async reconcile(): Promise<LearnReconciliation> {
    const interruptedTurns = this.store.interruptRunningTurns('Moxy restarted during this turn')
    const orphanedSessions = await this.options.adapters.reconcileSessions(LEARN_SESSION_PREFIX)
    return { interruptedTurns, orphanedSessions }
  }

  interruptAll(): Learn.LearnTurn[] {
    const interrupted = this.store.interruptRunningTurns('Moxy stopped during this turn')
    for (const session of this.sessions.values()) void session.cancel().catch(() => undefined)
    return interrupted
  }

  async settled(scope: Learn.LearnScope): Promise<void> {
    await this.inFlight.get(scope)
  }

  async idle(): Promise<void> {
    await Promise.all(this.inFlight.values())
  }

  async close(): Promise<void> {
    this.closed = true
    this.interruptAll()
    if (!(await settlesWithin(this.idle(), CLOSE_TIMEOUT_MS))) {
      this.options.log(`learn service did not stop within ${CLOSE_TIMEOUT_MS} ms`)
    }
  }

  private runningTurn(topicId: string | null): Learn.LearnTurn | null {
    return this.store.turns(topicId).find(turn => turn.status === 'in_progress') ?? null
  }

  private runInBackground(scope: Learn.LearnScope, turn: Learn.LearnTurn): void {
    const work = this.executeTurn(scope, turn)
      .catch((error: unknown) => this.options.log(`learn ${scope} turn ${turn.id} failed: ${errorText(error)}`))
      .finally(() => {
        if (this.inFlight.get(scope) === work) this.inFlight.delete(scope)
      })
    this.inFlight.set(scope, work)
  }

  private async executeTurn(scope: Learn.LearnScope, turn: Learn.LearnTurn): Promise<void> {
    const recovery = (error: string | null) =>
      recoveryFor({
        engine: turn.engine,
        error,
        limits: this.options.limits?.() ?? [],
        available: this.options.available ?? (() => false),
      })
    const preflight = recovery(null)
    if (preflight) {
      this.finishTurn(turn.id, { status: 'failed', output: null, error: preflight.reason, recovery: preflight, nativeSessionId: null })
      return
    }
    let session: AdapterSession | null = null
    let ending: Learn.LearnTurnEnding
    try {
      if (!isOrchestratorEngine(turn.engine)) throw new Error(`${engineSpec(turn.engine).name} cannot run the Learn tutor`)
      if (!this.isTurnActive(turn)) return
      session = await this.openTutorSession(scope, turn)
      this.sessions.set(scope, session)
      if (!this.isTurnActive(turn)) return
      const reply = await session.prompt(this.buildPrompt(turn, session.loaded))
      ending = {
        status: reply.error ? 'failed' : 'completed',
        output: reply.output || null,
        error: reply.error,
        nativeSessionId: reply.nativeSessionId,
        recovery: reply.error ? recovery(reply.error) : null,
      }
    } catch (error) {
      if (this.closed) return
      const message = errorText(error)
      ending = { status: 'failed', output: null, error: message, recovery: recovery(message), nativeSessionId: null }
    } finally {
      this.sessions.delete(scope)
      await session?.close().catch(() => undefined)
    }
    if (!this.closed) this.finishTurn(turn.id, ending)
  }

  private async openTutorSession(scope: Learn.LearnScope, turn: Learn.LearnTurn): Promise<AdapterSession> {
    const saved = this.store.session(scope)
    const canResume =
      saved?.nativeSessionId !== null &&
      saved?.nativeSessionId !== undefined &&
      saved.engine === turn.engine &&
      saved.model === turn.model &&
      saved.effort === turn.effort &&
      saved.sessionTurns < MAX_LEARN_SESSION_TURNS
    if (saved && !canResume) this.store.resetSession(scope)
    const resumeId = canResume ? saved.nativeSessionId : null
    const baseMcp = typeof this.options.mcp === 'function' ? this.options.mcp() : this.options.mcp
    const sessionOptions: SessionOptions = {
      engine: turn.engine,
      cwd: this.options.cwd,
      model: turn.model,
      effort: turn.effort,
      systemPrompt: this.systemPromptFor(turn),
      mcp: { url: learnMcpUrl(baseMcp.url, scope), token: baseMcp.token },
      allowedTools: [MOXY_MCP_TOOLS, ...LEARN_ALLOWED_TOOLS],
      disallowedTools: LEARN_DISALLOWED_TOOLS,
      sessionKey: `${LEARN_SESSION_PREFIX}${turn.id}`,
      timeoutMs: this.options.timeoutMs ?? DEFAULT_LEARN_TURN_TIMEOUT_MS,
    }
    const adapter = this.options.adapters.forEngine(turn.engine)
    const session = resumeId ? await adapter.loadSession(resumeId, sessionOptions) : await adapter.newSession(sessionOptions)
    if (!session.loaded && resumeId !== null) this.store.resetSession(scope)
    return session
  }

  private systemPromptFor(turn: Learn.LearnTurn): string {
    if (turn.topicId === null) return learnHomePrompt({ engine: turn.engine, topics: this.store.listTopics() })
    return learnTopicPrompt({
      engine: turn.engine,
      topic: this.store.mustGetTopic(turn.topicId),
      objectives: this.store.objectives(turn.topicId),
    })
  }

  private buildPrompt(turn: Learn.LearnTurn, loaded: boolean): string {
    const userMessage = renderUserMessage({ text: turn.input, attachments: turn.attachments })
    if (loaded) return userMessage
    const context = learnHandoffContext(
      {
        topic: turn.topicId === null ? null : this.store.mustGetTopic(turn.topicId),
        topics: this.store.listTopics(),
        objectives: turn.topicId === null ? [] : this.store.objectives(turn.topicId),
        events: turn.topicId === null ? [] : this.store.objectiveEvents(turn.topicId, 20),
        turns: this.store.turns(turn.topicId),
      },
      turn.id,
    )
    return withContext(context, userMessage)
  }

  private isTurnActive(turn: Learn.LearnTurn): boolean {
    return !this.closed && this.runningTurn(turn.topicId)?.id === turn.id
  }

  private finishTurn(turnId: number, ending: Learn.LearnTurnEnding): void {
    const ended = this.store.endTurn(turnId, ending)
    if (ended.status === 'completed' || ended.status === 'failed') this.options.onTurnEnded?.(ended)
  }
}
