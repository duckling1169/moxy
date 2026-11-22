import type { Database } from '../src/db/database.js'
import { LearnStore } from '../src/learn/store.js'

const objectivesFor = (title: string) => [
  { label: `Explain ${title} core concepts`, passBar: `Describes the main model and invariants of ${title} in own words.` },
  { label: `Apply ${title} to a small example`, passBar: `Traces an example and predicts the outcome accurately.` },
  { label: `Diagnose common ${title} pitfalls`, passBar: `Identifies the root cause of a typical mistake and fixes it.` },
]

export function seedPreviewLearn(database: Database): void {
  const nowMs = Date.now()
  let currentIso = new Date(nowMs - 48 * 3_600_000).toISOString()
  const store = new LearnStore(database, () => currentIso)
  const setHoursAgo = (hours: number) => {
    currentIso = new Date(nowMs - hours * 3_600_000).toISOString()
  }
  const addChat = (chat: { topicId: string; source: string; input: string; output: string }) => {
    const { turn } = store.startTurn({
      topicId: chat.topicId,
      source: chat.source,
      input: chat.input,
      engine: 'claude',
      model: 'preview-opus',
      effort: 'medium',
    })
    store.endTurn(turn.id, { status: 'completed', output: chat.output, error: null, nativeSessionId: 'preview' })
  }

  const http = store.createTopic({ id: 'preview-http', title: 'HTTP', parents: ['computing-information'], tags: ['web'] })
  const httpObjectives = store.setObjectives(http.id, objectivesFor(http.title))
  setHoursAgo(4)
  const httpAnswer = 'HTTP is stateless, methods signal semantics, and status codes distinguish client and server failures.'
  addChat({ topicId: http.id, source: 'seed:learn:http', input: httpAnswer, output: 'Solid summary of HTTP semantics and status codes.' })
  for (const objective of httpObjectives) {
    store.updateObjective({
      objectiveId: objective.id,
      state: 'proficient',
      quote: 'HTTP is stateless',
      rationale: 'Explained accurately in chat.',
      userMessage: httpAnswer,
      quickCheck: true,
    })
  }

  const indexes = store.createTopic({
    id: 'preview-indexes',
    title: 'SQL Indexes',
    parents: ['computing-information'],
    tags: ['databases'],
  })
  const indexObjectives = store.setObjectives(indexes.id, objectivesFor(indexes.title))
  setHoursAgo(2)
  const indexAnswer = 'A B-tree index speeds up range queries by keeping keys sorted, though writes cost extra.'
  addChat({
    topicId: indexes.id,
    source: 'seed:learn:indexes',
    input: indexAnswer,
    output: 'Good intuition on B-tree reads and write amplification.',
  })
  if (indexObjectives[0]) {
    store.updateObjective({
      objectiveId: indexObjectives[0].id,
      state: 'proficient',
      quote: 'B-tree index speeds up range queries',
      rationale: 'Explained B-tree lookups clearly.',
      userMessage: indexAnswer,
      quickCheck: true,
    })
  }
  if (indexObjectives[1]) {
    store.updateObjective({
      objectiveId: indexObjectives[1].id,
      state: 'limited',
      quote: 'writes cost extra',
      rationale: 'Mentioned write cost without tracing leaf splits.',
      userMessage: indexAnswer,
    })
  }

  const graphs = store.createTopic({ id: 'preview-graphs', title: 'Graph Theory', parents: ['science'], tags: ['math'] })
  store.setObjectives(graphs.id, objectivesFor(graphs.title))
  setHoursAgo(6)
  addChat({
    topicId: graphs.id,
    source: 'seed:learn:graphs',
    input: 'Where should I start with graph traversal?',
    output: 'Let us start by comparing BFS and DFS.',
  })

  for (const item of [
    { id: 'preview-tcp', title: 'TCP Congestion Control', parent: 'computing-information', tags: ['networking'] },
    { id: 'preview-thermo', title: 'Thermodynamics', parent: 'science', tags: ['physics'] },
    { id: 'preview-rome', title: 'Roman Republic', parent: 'history-geography', tags: ['history'] },
  ]) {
    const topic = store.createTopic({ id: item.id, title: item.title, parents: [item.parent], tags: item.tags })
    store.setObjectives(topic.id, objectivesFor(topic.title))
  }
}
