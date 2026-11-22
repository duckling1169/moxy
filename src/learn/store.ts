import { randomBytes } from 'node:crypto'

import type { Message, ModelChoice } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import type * as Learn from '../contracts/learn.js'
import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { now } from '../shared/clock.js'
import * as Rows from './rows.js'
import { cleanTags, findMatchingTopic, findSimilarTopics, normalizeTopicTitle } from './topic-index.js'
import type { SimilarTopicMatch } from './topic-index.js'

export const scopeForTopic = (topicId: string | null): Learn.LearnScope => (topicId === null ? 'home' : `topic:${topicId}`)

export class LearnStore {
  constructor(
    private readonly database: Database,
    private readonly clock: () => string = now,
  ) {}

  createTopic(input: Learn.NewLearnTopic): Learn.LearnTopic {
    const id = this.database.transaction(() => {
      const title = input.title.trim()
      if (!title) throw new Error('Topic title cannot be empty.')
      const existing = findMatchingTopic(this.topicTitles(), title)
      if (existing) return existing.id
      const topicId = input.id ?? this.nextTopicId()
      const at = this.clock()
      const tags = JSON.stringify(cleanTags(input.tags ?? []))
      const sql =
        'INSERT INTO learn_topics (id, title, tags_json, self_assessed, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      this.sql(sql).run(topicId, title, tags, Number(Boolean(input.selfAssessed)), input.notes ?? '', at, at)
      for (const parentId of input.parents ?? []) this.insertEdge(parentId, topicId, 'subtopic')
      for (const subtopicId of input.subtopics ?? []) this.insertEdge(topicId, subtopicId, 'subtopic')
      for (const relatedId of input.related ?? []) this.insertEdge(topicId, relatedId, 'related')
      for (const prerequisiteId of input.prerequisites ?? []) this.insertEdge(topicId, prerequisiteId, 'prerequisite')
      return topicId
    })
    return this.mustGetTopic(id)
  }

  updateTopic(id: string, mutation: Learn.LearnTopicMutation): Learn.LearnTopic {
    this.database.transaction(() => {
      const current = this.mustGetTopicRow(id)
      const title = mutation.title === undefined ? String(current.title) : mutation.title.trim()
      if (!title) throw new Error('Topic title cannot be empty.')
      if (mutation.title !== undefined) {
        const collision = findMatchingTopic(
          this.topicTitles().filter(row => row.id !== id),
          title,
        )
        if (collision) throw new Error(`A topic matching "${title}" already exists (${collision.title}).`)
      }
      const tags = mutation.tags === undefined ? String(current.tags_json) : JSON.stringify(cleanTags(mutation.tags))
      const selfAssessed = mutation.selfAssessed === undefined ? Number(current.self_assessed) : Number(mutation.selfAssessed)
      const notes = mutation.notes === undefined ? String(current.notes) : mutation.notes
      const sql = 'UPDATE learn_topics SET title = ?, tags_json = ?, self_assessed = ?, notes = ?, updated_at = ? WHERE id = ?'
      this.sql(sql).run(title, tags, selfAssessed, notes, this.clock(), id)
    })
    return this.mustGetTopic(id)
  }

  deleteTopic(id: string): boolean {
    return Number(this.sql('DELETE FROM learn_topics WHERE id = ?').run(id).changes) > 0
  }

  getTopic(id: string): Learn.LearnTopic | null {
    return this.listTopics().find(topic => topic.id === id) ?? null
  }

  mustGetTopic(id: string): Learn.LearnTopic {
    const topic = this.getTopic(id)
    if (!topic) throw new Error(`unknown learn topic ${id}`)
    return topic
  }

  listTopics(): Learn.LearnTopic[] {
    const rows = this.sql('SELECT * FROM learn_topics ORDER BY created_at, rowid').all() as Row[]
    const edges = this.sql('SELECT source_id, target_id, kind FROM learn_edges ORDER BY source_id, target_id').all() as Row[]
    const objectives = this.sql('SELECT topic_id, state, next_review_at FROM learn_objectives ORDER BY topic_id, position').all() as Row[]
    const running = this.sql(
      `SELECT DISTINCT topic_id FROM learn_turns WHERE status = 'in_progress' AND topic_id IS NOT NULL`,
    ).all() as Row[]
    const lastChats = this.sql(
      `SELECT topic_id, MAX(COALESCE(ended_at, started_at)) AS last_chat_at FROM learn_turns WHERE topic_id IS NOT NULL GROUP BY topic_id`,
    ).all() as Row[]
    const runningIds = new Set(running.map(row => String(row.topic_id)))
    const lastChatByTopic = new Map(lastChats.map(row => [String(row.topic_id), String(row.last_chat_at)]))
    return Rows.buildLearnTopics({ rows, edges, objectives, runningIds, lastChatByTopic, nowIso: this.clock() })
  }

  topicIndex(): Learn.LearnTopicIndexEntry[] {
    return this.listTopics().map(t => ({
      id: t.id,
      title: t.title,
      normalizedTitle: normalizeTopicTitle(t.title),
      parents: t.parents,
      subtopics: t.subtopics,
      prerequisites: t.prerequisites,
      tags: t.tags,
    }))
  }

  searchSimilarTopics(query: string, limit = 5): SimilarTopicMatch<Learn.LearnTopic>[] {
    return findSimilarTopics(this.listTopics(), query, limit)
  }

  createEdge(sourceId: string, targetId: string, kind: Learn.LearnEdgeKind): void {
    this.database.transaction(() => this.insertEdge(sourceId, targetId, kind))
  }

  deleteEdge(sourceId: string, targetId: string, kind: Learn.LearnEdgeKind): boolean {
    const [first, second] = kind === 'related' && sourceId > targetId ? [targetId, sourceId] : [sourceId, targetId]
    return (
      Number(this.sql('DELETE FROM learn_edges WHERE source_id = ? AND target_id = ? AND kind = ?').run(first, second, kind).changes) > 0
    )
  }

  objectives(topicId: string): Learn.LearnObjective[] {
    this.mustGetTopicRow(topicId)
    return Rows.queryObjectives(this.database, topicId, this.clock())
  }

  getObjective(objectiveId: number): Learn.LearnObjective | null {
    const row = this.sql('SELECT * FROM learn_objectives WHERE id = ?').get(objectiveId) as Row | undefined
    return row ? Rows.toObjective(row, this.clock()) : null
  }

  objectiveEvents(topicId: string, limit?: number): Learn.LearnObjectiveEvent[] {
    this.mustGetTopicRow(topicId)
    const allSql = 'SELECT * FROM learn_objective_events WHERE topic_id = ? ORDER BY id'
    const tailSql = 'SELECT * FROM (SELECT * FROM learn_objective_events WHERE topic_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id'
    const rows = (limit === undefined ? this.sql(allSql).all(topicId) : this.sql(tailSql).all(topicId, limit)) as Row[]
    return rows.map(Rows.toObjectiveEvent)
  }

  setObjectives(topicId: string, drafts: readonly Learn.LearnObjectiveDraft[]): Learn.LearnObjective[] {
    return this.database.transaction(() => {
      this.mustGetTopicRow(topicId)
      if (!this.isLeafTopic(topicId)) {
        throw new Error('Only leaf topics have objectives; parent topics derive breadth and depth from descendant leaves.')
      }
      const at = this.clock()
      Rows.syncTopicObjectives(this.database, topicId, { drafts, existing: Rows.queryObjectives(this.database, topicId, at), now: at })
      return Rows.queryObjectives(this.database, topicId, at)
    })
  }

  updateObjective(input: Learn.UpdateObjectiveInput) {
    return this.database.transaction(() => {
      const objRow = this.sql('SELECT * FROM learn_objectives WHERE id = ?').get(input.objectiveId) as Row | undefined
      if (!objRow) throw new Error(`unknown learn objective ${input.objectiveId}`)
      const at = this.clock()
      const current = Rows.toObjective(objRow, at)
      this.mustGetTopicRow(current.topicId)
      const userMessage = this.resolveUserMessage(current.topicId, input.turnId ?? null, input.userMessage)
      const updated = Rows.applyObjectiveUpdate(this.database, input, {
        current,
        userMessage,
        isLeaf: this.isLeafTopic(current.topicId),
        now: at,
      })
      return { ...updated, topic: this.mustGetTopic(current.topicId) }
    })
  }

  session(scope: Learn.LearnScope): Learn.LearnSession | null {
    const row = this.sql('SELECT * FROM learn_sessions WHERE scope = ?').get(scope) as Row | undefined
    return row ? Rows.toSession(row) : null
  }

  saveSession(scope: Learn.LearnScope, state: ModelChoice & { nativeSessionId: string | null; sessionTurns: number }): Learn.LearnSession {
    return Rows.upsertLearnSession(this.database, scope, { ...state, now: this.clock() })
  }

  resetSession(scope: Learn.LearnScope): void {
    this.sql('UPDATE learn_sessions SET native_session_id = NULL, session_turns = 0, updated_at = ? WHERE scope = ?').run(
      this.clock(),
      scope,
    )
  }

  startTurn(input: Learn.StartLearnTurn): { turn: Learn.LearnTurn; created: boolean } {
    return this.database.transaction(() => {
      if (input.topicId !== null) this.mustGetTopicRow(input.topicId)
      return Rows.insertLearnTurn(this.database, input, this.clock())
    })
  }

  endTurn(turnId: number, ending: Learn.LearnTurnEnding): Learn.LearnTurn {
    return this.database.transaction(() => {
      const current = this.mustGetTurn(turnId)
      Rows.finishLearnTurn(this.database, current, { scope: scopeForTopic(current.topicId), ending, now: this.clock() })
      return this.mustGetTurn(turnId)
    })
  }

  stopRunningTurn(topicId: string | null, reason: string | null = 'stopped'): Learn.LearnTurn | null {
    return this.database.transaction(() => {
      if (topicId !== null) this.mustGetTopicRow(topicId)
      const stopSql = `UPDATE learn_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE topic_id IS ? AND status = 'in_progress' RETURNING *`
      const row = this.sql(stopSql).get(reason, this.clock(), topicId) as Row | undefined
      if (!row) return null
      this.resetSession(scopeForTopic(topicId))
      return Rows.toLearnTurn(row)
    })
  }

  retryTurn(turnId: number, choice?: ModelChoice): Learn.LearnTurn {
    return this.database.transaction(() => {
      const turn = this.mustGetTurn(turnId)
      if (turn.status !== 'failed' || turn.retried) {
        throw new Error(`learn turn ${turnId} is ${turn.retried ? 'already retried' : turn.status}; only a failed turn can be retried`)
      }
      if (this.sql(`SELECT 1 FROM learn_turns WHERE topic_id IS ? AND status = 'in_progress'`).get(turn.topicId)) {
        throw new Error('A turn is already in progress for this chat; wait for it or stop it first.')
      }
      const at = this.clock()
      this.sql('UPDATE learn_turns SET retried_at = ? WHERE id = ?').run(at, turnId)
      this.resetSession(scopeForTopic(turn.topicId))
      const modelChoice = choice ?? { engine: turn.engine, model: turn.model, effort: turn.effort }
      const retryInput = {
        ...modelChoice,
        topicId: turn.topicId,
        source: `${turn.source}:retry:${turnId}`,
        input: turn.input,
        attachments: turn.attachments,
      }
      return Rows.insertLearnTurn(this.database, retryInput, at).turn
    })
  }

  interruptRunningTurns(reason: string): Learn.LearnTurn[] {
    return this.database.transaction(() => {
      const sql = `UPDATE learn_turns SET status = 'cancelled', error = ?, ended_at = ? WHERE status = 'in_progress' RETURNING *`
      const turns = (this.sql(sql).all(reason, this.clock()) as Row[]).map(Rows.toLearnTurn)
      for (const turn of turns) this.resetSession(scopeForTopic(turn.topicId))
      return turns
    })
  }

  turns(topicId: string | null): Learn.LearnTurn[] {
    return (this.sql('SELECT * FROM learn_turns WHERE topic_id IS ? ORDER BY id').all(topicId) as Row[]).map(Rows.toLearnTurn)
  }

  messages(topicId: string | null): Message[] {
    return this.turns(topicId).flatMap((turn): Message[] => [
      {
        role: 'user',
        inboxId: turn.id,
        source: turn.source,
        text: turn.input,
        ...(turn.attachments.length ? { attachments: turn.attachments } : {}),
        at: turn.startedAt,
        orchestratorTurnId: turn.id,
      },
      { role: 'orchestrator', turn },
    ])
  }

  homeRunning(): boolean {
    return Boolean(this.sql(`SELECT 1 FROM learn_turns WHERE topic_id IS NULL AND status = 'in_progress'`).get())
  }

  referencedUploadIds(): Set<string> {
    const rows = this.sql('SELECT attachments_json FROM learn_turns WHERE attachments_json IS NOT NULL').all() as Row[]
    const ids = new Set<string>()
    for (const row of rows) {
      for (const item of JSON.parse(String(row.attachments_json)) as MessageAttachment[]) ids.add(item.id)
    }
    return ids
  }

  private sql(statement: string) {
    return this.database.prepare(statement)
  }

  private insertEdge(sourceId: string, targetId: string, kind: Learn.LearnEdgeKind): void {
    this.mustGetTopicRow(sourceId)
    this.mustGetTopicRow(targetId)
    Rows.insertLearnEdge(this.database, { sourceId, targetId, kind })
  }

  private mustGetTurn(turnId: number): Learn.LearnTurn {
    const row = this.sql('SELECT * FROM learn_turns WHERE id = ?').get(turnId) as Row | undefined
    if (!row) throw new Error(`unknown learn turn ${turnId}`)
    return Rows.toLearnTurn(row)
  }

  private mustGetTopicRow(id: string): Row {
    const row = this.sql('SELECT * FROM learn_topics WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new Error(`unknown learn topic ${id}`)
    return row
  }

  private isLeafTopic(topicId: string): boolean {
    return !this.sql(`SELECT 1 FROM learn_edges WHERE source_id = ? AND kind = 'subtopic'`).get(topicId)
  }

  private resolveUserMessage(topicId: string, turnId: number | null, fallback?: string): string {
    if (fallback !== undefined) return fallback
    if (turnId === null) return ''
    const turn = this.mustGetTurn(turnId)
    if (turn.topicId !== topicId || turn.status !== 'in_progress') {
      throw new Error(`learn turn ${turnId} is not an active turn for topic ${topicId}`)
    }
    return turn.input
  }

  private topicTitles(): { id: string; title: string }[] {
    const rows = this.sql('SELECT id, title FROM learn_topics ORDER BY created_at, rowid').all() as Row[]
    return rows.map(row => ({ id: String(row.id), title: String(row.title) }))
  }

  private nextTopicId(): string {
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = randomBytes(4).toString('hex')
      if (!this.sql('SELECT 1 FROM learn_topics WHERE id = ?').get(candidate)) return candidate
    }
    throw new Error('Failed to generate unique learn topic id')
  }
}
