import type { LearnEdgeKind, LearnObjective, LearnObjectiveDraft } from '../contracts/learn.js'
import type { Database } from '../db/database.js'
import type { Row } from '../db/rows.js'
import { pushMap, reachesNode, toObjective, validateObjectiveDrafts } from './scoring.js'

export type SimilarTopicMatch<T> = {
  topic: T
  similarity: number
}

const INVARIANT_ENDINGS = new Set(['series', 'species', 'bayes', 'kubernetes', 'postgres'])
const IRREGULAR_PLURALS: Readonly<Record<string, string>> = {
  matrices: 'matrix',
  vertices: 'vertex',
  indices: 'index',
  axes: 'axis',
  analyses: 'analysis',
  hypotheses: 'hypothesis',
  theses: 'thesis',
  parentheses: 'parenthesis',
  criteria: 'criterion',
  phenomena: 'phenomenon',
}

export function cleanTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map(tag => tag.trim()).filter(Boolean))]
}

export function normalizeTopicTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/['\u2018\u2019]s\b/g, '')
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^the\s+/, '')
  if (!cleaned) return ''
  const words = cleaned.split(' ').map(singularizeWord)
  const withoutAnd = words.filter(word => word !== 'and')
  return (withoutAnd.length > 0 ? withoutAnd : words).join(' ')
}

export function findMatchingTopic<T extends { title: string }>(topics: readonly T[], title: string): T | null {
  const target = normalizeTopicTitle(title)
  if (!target) return null
  return topics.find(topic => normalizeTopicTitle(topic.title) === target) ?? null
}

export function findSimilarTopics<T extends { id: string; title: string; tags?: readonly string[] }>(
  topics: readonly T[],
  query: string,
  limit = 5,
): SimilarTopicMatch<T>[] {
  const normalizedQuery = normalizeTopicTitle(query)
  if (!normalizedQuery || limit <= 0) return []
  const matches: SimilarTopicMatch<T>[] = []
  for (const topic of topics) {
    const similarity = scoreTopicSimilarity(topic, normalizedQuery)
    if (similarity >= 0.35) matches.push({ topic, similarity })
  }
  return matches.sort((a, b) => b.similarity - a.similarity || a.topic.title.localeCompare(b.topic.title)).slice(0, limit)
}

export function syncTopicObjectives(
  database: Database,
  topicId: string,
  state: { drafts: readonly LearnObjectiveDraft[]; existing: readonly LearnObjective[]; now: string },
): void {
  const cleaned = validateObjectiveDrafts(state.drafts)
  const keyOf = (label: string) => normalizeTopicTitle(label) || label.toLowerCase()
  const byKey = new Map(state.existing.map(item => [keyOf(item.label), item]))
  const matchedIds = new Set(cleaned.map(draft => byKey.get(keyOf(draft.label))?.id).filter((id): id is number => id !== undefined))
  for (const item of state.existing) {
    if (!matchedIds.has(item.id)) database.prepare('DELETE FROM learn_objectives WHERE id = ?').run(item.id)
  }
  database.prepare('UPDATE learn_objectives SET position = id + 1000 WHERE topic_id = ?').run(topicId)
  const updateSql = 'UPDATE learn_objectives SET position = ?, label = ?, pass_bar = ?, updated_at = ? WHERE id = ?'
  const insertSql = 'INSERT INTO learn_objectives (topic_id, position, label, pass_bar, state, updated_at) VALUES (?, ?, ?, ?, 0, ?)'
  for (const [position, draft] of cleaned.entries()) {
    const match = byKey.get(keyOf(draft.label))
    if (match && matchedIds.has(match.id)) database.prepare(updateSql).run(position, draft.label, draft.passBar, state.now, match.id)
    else database.prepare(insertSql).run(topicId, position, draft.label, draft.passBar, state.now)
  }
  database.prepare('UPDATE learn_topics SET updated_at = ? WHERE id = ?').run(state.now, topicId)
}

export function queryObjectives(database: Database, topicId: string): LearnObjective[] {
  const rows = database.prepare('SELECT * FROM learn_objectives WHERE topic_id = ? ORDER BY position').all(topicId) as Row[]
  return rows.map(toObjective)
}

export function insertLearnEdge(database: Database, edge: { sourceId: string; targetId: string; kind: LearnEdgeKind }): void {
  const { sourceId, targetId, kind } = edge
  if (sourceId === targetId) throw new Error('A topic cannot link to itself.')
  if (kind === 'related') {
    const [first, second] = sourceId < targetId ? [sourceId, targetId] : [targetId, sourceId]
    database
      .prepare(`INSERT INTO learn_edges (source_id, target_id, kind) VALUES (?, ?, 'related') ON CONFLICT DO NOTHING`)
      .run(first, second)
    return
  }
  const rows = database.prepare('SELECT source_id, target_id FROM learn_edges WHERE kind = ?').all(kind) as Row[]
  const edges = new Map<string, string[]>()
  for (const row of rows) pushMap(edges, String(row.source_id), String(row.target_id))
  if (reachesNode(edges, targetId, sourceId)) {
    throw new Error(`Cannot add ${kind} edge from ${sourceId} to ${targetId}: it would create a cycle.`)
  }
  database
    .prepare('INSERT INTO learn_edges (source_id, target_id, kind) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
    .run(sourceId, targetId, kind)
}

function singularizeWord(word: string): string {
  if (word.length <= 3 || INVARIANT_ENDINGS.has(word)) return word
  const irregular = IRREGULAR_PLURALS[word]
  if (irregular) return irregular
  if (word.length > 4 && /[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`
  if (/(?:xes|ches|shes|sses|zes)$/.test(word)) return word.slice(0, -2)
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1)
  return word
}

function scoreTopicSimilarity(topic: { title: string; tags?: readonly string[] }, normalizedQuery: string): number {
  const normalizedTitle = normalizeTopicTitle(topic.title)
  if (!normalizedTitle) return 0
  if (normalizedTitle === normalizedQuery) return 1

  const shorter = Math.min(normalizedTitle.length, normalizedQuery.length)
  const longer = Math.max(normalizedTitle.length, normalizedQuery.length)
  const substringScore =
    normalizedTitle.includes(normalizedQuery) || normalizedQuery.includes(normalizedTitle) ? 0.75 + 0.2 * (shorter / longer) : 0

  const tagTokens = (topic.tags ?? []).flatMap(tag => normalizeTopicTitle(tag).split(' ').filter(Boolean))
  const tokenScore = scoreTokens(normalizedQuery.split(' '), normalizedTitle.split(' '), tagTokens)
  const bigramScore = diceBigrams(normalizedQuery, normalizedTitle)
  return Number(Math.max(substringScore, tokenScore, bigramScore).toFixed(4))
}

function scoreTokens(queryTokens: readonly string[], titleTokens: readonly string[], tagTokens: readonly string[]): number {
  if (queryTokens.length === 0 || titleTokens.length === 0) return 0
  const allCandidate = [...titleTokens, ...tagTokens]
  const matchedQuery = queryTokens.filter(q => allCandidate.some(t => t === q || (q.length >= 3 && (t.startsWith(q) || q.startsWith(t)))))
  if (matchedQuery.length === 0) return 0
  const titleMatches = queryTokens.filter(q => titleTokens.includes(q)).length
  const unionSize = new Set([...queryTokens, ...titleTokens]).size
  const jaccard = titleMatches / unionSize
  const queryCoverage = matchedQuery.length / queryTokens.length
  return Math.min(0.95, queryCoverage * 0.65 + jaccard * 0.35)
}

function diceBigrams(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0
  const left = bigrams(a)
  const right = bigrams(b)
  let overlap = 0
  for (const [gram, count] of left) {
    overlap += Math.min(count, right.get(gram) ?? 0)
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1))
}

function bigrams(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (let index = 0; index < text.length - 1; index++) {
    const gram = text.slice(index, index + 2)
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }
  return counts
}
