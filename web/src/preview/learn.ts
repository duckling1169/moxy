import type { Message, ModelChoice } from '@contracts/api'
import type { LearnObjective, LearnObjectiveState, LearnTopic } from '@contracts/learn'

const SAMPLE_AT = '2026-11-20T12:00:00.000Z'
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

type SampleSpec = {
  score?: number
  parents?: string[]
  tags?: string[]
  related?: string[]
  prerequisites?: string[]
  due?: boolean
  lastChatAt?: string | null
  history?: [string, string]
}

type RawSample = SampleSpec & { id: string; title: string }

const sample = (id: string, title: string, spec: SampleSpec = {}): RawSample => ({ id, title, ...spec })

const RAW_SAMPLES: RawSample[] = [
  sample('programming', 'Programming'),
  sample('python', 'Python', {
    parents: ['programming'],
    history: [
      'How do generators save memory?',
      'They yield one value at a time instead of building a whole list. Try tracing a generator over three items.',
    ],
  }),
  sample('pandas', 'pandas', { parents: ['python'], tags: ['data analysis'] }),
  sample('dataframes', 'DataFrames', { score: 78, parents: ['pandas'], tags: ['data analysis'], lastChatAt: hoursAgo(6) }),
  sample('groupby', 'groupby', { score: 48, parents: ['pandas'], tags: ['data analysis'], due: true, lastChatAt: hoursAgo(2) }),
  sample('joins', 'Merging and joins', { score: 62, parents: ['pandas'], tags: ['data analysis'], related: ['sql'] }),
  sample('tensorflow', 'TensorFlow', { parents: ['python', 'ai'] }),
  sample('tf-data', 'tf.data pipelines', { score: 0, parents: ['tensorflow'], lastChatAt: hoursAgo(18) }),
  sample('keras', 'Keras layers', { score: 32, parents: ['tensorflow'] }),
  sample('decorators', 'Decorators', { score: 72, parents: ['python'] }),
  sample('generators', 'Generators', { score: 80, parents: ['python'] }),
  sample('typing', 'Typing', { score: 100, parents: ['python'], related: ['typescript'], lastChatAt: hoursAgo(30) }),
  sample('typescript', 'TypeScript', { parents: ['programming'] }),
  sample('generics', 'Generics', { score: 85, parents: ['typescript'] }),
  sample('unions', 'Discriminated unions', { score: 100, parents: ['typescript'], lastChatAt: hoursAgo(12) }),
  sample('react', 'React', { parents: ['typescript'] }),
  sample('hooks', 'Hooks', { score: 100, parents: ['react'] }),
  sample('rendering', 'Rendering and state', { score: 76, parents: ['react'] }),
  sample('systems', 'Systems', { parents: ['programming'] }),
  sample('concurrency', 'Concurrency', { score: 56, parents: ['systems'] }),
  sample('memory', 'Memory ownership', { score: 0, parents: ['systems'] }),
  sample('ai', 'AI'),
  sample('pytorch', 'PyTorch', {
    parents: ['ai', 'python'],
    history: [
      'What does autograd keep track of?',
      'It records operations on tensors so it can work backward through the computation and calculate gradients.',
    ],
  }),
  sample('tensors', 'Tensors', { score: 74, parents: ['pytorch'], related: ['linear-algebra', 'tensorflow'], prerequisites: ['vectors'] }),
  sample('autograd', 'Autograd', { score: 42, parents: ['pytorch'], prerequisites: ['gradients'], due: true }),
  sample('module', 'nn.Module', { score: 64, parents: ['pytorch'] }),
  sample('training', 'Training loop', { score: 51, parents: ['pytorch'], related: ['optimization'] }),
  sample('transformers', 'Transformers', { parents: ['ai'] }),
  sample('attention', 'Attention', { score: 38, parents: ['transformers'], related: ['matrices'], prerequisites: ['matrices'] }),
  sample('embeddings', 'Embeddings', { score: 67, parents: ['transformers'], related: ['vectors'] }),
  sample('evaluation', 'Model evaluation', { score: 46, parents: ['ai'], related: ['statistics'] }),
  sample('math', 'Math'),
  sample('linear-algebra', 'Linear algebra', { parents: ['math'] }),
  sample('vectors', 'Vectors', { score: 86, parents: ['linear-algebra'] }),
  sample('matrices', 'Matrices', { score: 71, parents: ['linear-algebra'], prerequisites: ['vectors'] }),
  sample('eigenvalues', 'Eigenvalues', { score: 39, parents: ['linear-algebra'], prerequisites: ['matrices'], due: true }),
  sample('probability', 'Probability', { parents: ['math'] }),
  sample('bayes', "Bayes' theorem", {
    score: 57,
    parents: ['probability'],
    prerequisites: ['conditional'],
    due: true,
    lastChatAt: hoursAgo(1),
    history: [
      'Why does the prior matter?',
      String.raw`A rare condition can produce fewer true positives than false positives. Compare both groups to estimate \(P(\text{condition} \mid \text{positive})\).`,
    ],
  }),
  sample('conditional', 'Conditional probability', { score: 65, parents: ['probability'] }),
  sample('markov', 'Markov chains', { score: 0, parents: ['probability'], related: ['eigenvalues'] }),
  sample('statistics', 'Statistics', { parents: ['math', 'probability'] }),
  sample('distributions', 'Distributions', { score: 69, parents: ['statistics'] }),
  sample('inference', 'Statistical inference', { score: 0, parents: ['statistics'], related: ['bayes'] }),
  sample('calculus', 'Calculus', { parents: ['math'] }),
  sample('gradients', 'Gradients', { score: 60, parents: ['calculus'], related: ['autograd'] }),
  sample('optimization', 'Optimization', { score: 44, parents: ['calculus'], related: ['training'] }),
  sample('databases', 'Databases', { parents: ['programming'] }),
  sample('sql', 'SQL', { score: 100, parents: ['databases'], lastChatAt: hoursAgo(48) }),
  sample('indexes', 'Indexes', { score: 63, parents: ['databases'] }),
  sample('networks', 'Networks', { parents: ['systems'] }),
  sample('http', 'HTTP', { score: 100, parents: ['networks'] }),
  sample('tcp', 'TCP', { parents: ['networks'], lastChatAt: hoursAgo(5) }),
]

const SAMPLE_HISTORIES = new Map<string, [string, string]>(
  RAW_SAMPLES.flatMap(item => (item.history ? [[item.id, item.history] as const] : [])),
)

function deriveLearnTopics(raw: readonly RawSample[]): LearnTopic[] {
  const subtopicsByParent = new Map<string, string[]>()
  const relatedById = new Map<string, Set<string>>()
  for (const item of raw) {
    for (const parent of item.parents ?? []) {
      const list = subtopicsByParent.get(parent) ?? []
      list.push(item.id)
      subtopicsByParent.set(parent, list)
    }
    for (const other of item.related ?? []) {
      const forward = relatedById.get(item.id) ?? new Set<string>()
      forward.add(other)
      relatedById.set(item.id, forward)
      const backward = relatedById.get(other) ?? new Set<string>()
      backward.add(item.id)
      relatedById.set(other, backward)
    }
  }
  const leafScores = new Map<string, number>()
  for (const item of raw) {
    if ((subtopicsByParent.get(item.id) ?? []).length === 0) leafScores.set(item.id, item.score ?? 0)
  }
  const descendantScores = (parentId: string): number[] => {
    const visited = new Set<string>([parentId])
    const queue = [...(subtopicsByParent.get(parentId) ?? [])]
    const scores: number[] = []
    for (const current of queue) {
      if (visited.has(current)) continue
      visited.add(current)
      const children = subtopicsByParent.get(current) ?? []
      if (children.length === 0) scores.push(leafScores.get(current) ?? 0)
      else queue.push(...children)
    }
    return scores
  }
  return raw.map(item => {
    const subtopics = subtopicsByParent.get(item.id) ?? []
    const isParent = subtopics.length > 0
    const leaves = isParent ? descendantScores(item.id) : []
    const started = leaves.filter(score => score > 0)
    let breadth: number | null = null
    let depth: number | null = null
    if (isParent) {
      breadth = leaves.length === 0 ? 0 : Math.round((started.length / leaves.length) * 100)
      depth = started.length === 0 ? 0 : Math.round(started.reduce((sum, s) => sum + s, 0) / started.length)
    }
    const due = !isParent && Boolean(item.due)
    return {
      id: item.id,
      title: item.title,
      parents: [...(item.parents ?? [])],
      subtopics,
      related: [...(relatedById.get(item.id) ?? [])],
      prerequisites: [...(item.prerequisites ?? [])],
      tags: [...(item.tags ?? [])],
      score: isParent ? null : (item.score ?? 0),
      breadth,
      depth,
      selfAssessed: false,
      due,
      nextReviewAt: due ? SAMPLE_AT : null,
      notes: '',
      running: false,
      lastChatAt: item.lastChatAt ?? null,
      createdAt: SAMPLE_AT,
      updatedAt: SAMPLE_AT,
    }
  })
}

export const initialLearnTopics: LearnTopic[] = deriveLearnTopics(RAW_SAMPLES)

function statesForScore(score: number): [LearnObjectiveState, LearnObjectiveState, LearnObjectiveState] {
  if (score >= 80) return ['proficient', 'proficient', 'proficient']
  if (score >= 60) return ['proficient', 'proficient', 'untested']
  if (score >= 40) return ['proficient', 'limited', 'untested']
  if (score > 0) return ['limited', 'untested', 'untested']
  return ['untested', 'untested', 'untested']
}

export function sampleObjectives(topic: LearnTopic): LearnObjective[] {
  if (topic.subtopics.length > 0) return []
  const states = statesForScore(topic.score ?? 0)
  const drafts = [
    { label: `Explain ${topic.title} fundamentals`, passBar: `States the core idea of ${topic.title} in own words.` },
    { label: `Trace a ${topic.title} example`, passBar: `Works through a concrete ${topic.title} problem without hints.` },
    { label: `Spot ${topic.title} edge cases`, passBar: `Identifies a common pitfall and explains how to avoid it.` },
  ]
  return drafts.map((draft, index) => {
    const state = states[index] ?? 'untested'
    return {
      id: index + 1,
      topicId: topic.id,
      position: index,
      label: draft.label,
      passBar: draft.passBar,
      state,
      lastTestedAt: state === 'untested' ? null : SAMPLE_AT,
      nextReviewAt: index === 0 && topic.due ? SAMPLE_AT : null,
      reviewStreak: state === 'proficient' ? 1 : 0,
      due: index === 0 && topic.due,
      evidenceQuote: null,
      rationale: null,
      updatedAt: SAMPLE_AT,
    }
  })
}

function parentCategory(title: string): string {
  if (/math|geometry|algebra|calculus/i.test(title)) return 'math'
  if (/neural|machine learning|llm|ai\b/i.test(title)) return 'ai'
  return 'programming'
}

export function topicRequest(text: string, topics: readonly LearnTopic[]): { topics: LearnTopic[]; added: LearnTopic[]; reply: string } {
  const request = /(?:learn|study|explore|understand)\s+(.+?)[.!?]*$/i.exec(text)
  const rawTitle = request?.[1]?.trim()
  if (!rawTitle) return { topics: [...topics], added: [], reply: "What topic would you like to learn? Try 'I want to learn Rust'." }
  const title = rawTitle.slice(0, 80)
  const existing = topics.find(item => item.title.toLowerCase() === title.toLowerCase())
  if (existing) {
    return { topics: [...topics], added: [], reply: `${existing.title} is already on your map. Select it to continue its chat.` }
  }
  const parent = parentCategory(title)
  const parentTitle = topics.find(item => item.id === parent)?.title ?? parent
  const id = crypto.randomUUID()
  const micro = /rust/i.test(title)
    ? ['Ownership and borrowing', 'Pattern matching']
    : [`${title}: fundamentals`, `${title}: first example`]
  const currentRaw: RawSample[] = topics.map(item => ({
    id: item.id,
    title: item.title,
    score: item.score ?? 0,
    parents: item.parents,
    tags: item.tags,
    related: item.related,
    prerequisites: item.prerequisites,
    due: item.due,
    lastChatAt: item.lastChatAt,
  }))
  const addedRaw: RawSample[] = [
    sample(id, title, { parents: [parent] }),
    ...micro.map(name => sample(crypto.randomUUID(), name, { parents: [id], tags: [title] })),
  ]
  const nextTopics = deriveLearnTopics([...currentRaw, ...addedRaw])
  const addedIds = new Set(addedRaw.map(item => item.id))
  return {
    topics: nextTopics,
    added: nextTopics.filter(item => addedIds.has(item.id)),
    reply: `Added ${title} under ${parentTitle}, with ${micro.join(' and ')}. Select a topic to start. What would you like to be able to do with ${title}?`,
  }
}

export function sampleReply(text: string, id: number, orchestrator: ModelChoice): Message {
  const at = new Date().toISOString()
  return {
    role: 'orchestrator',
    turn: {
      ...orchestrator,
      id,
      status: 'completed',
      output: text,
      error: null,
      startedAt: at,
      endedAt: at,
      retried: false,
      recovery: null,
    },
  }
}

export function sampleHistory(topic: LearnTopic | undefined, orchestrator: ModelChoice): Message[] {
  if (!topic) return []
  const history = SAMPLE_HISTORIES.get(topic.id)
  if (!history) return [sampleReply(`What would you like to understand about ${topic.title}?`, 0, orchestrator)]
  return [
    { role: 'user', inboxId: 0, source: 'sample', text: history[0], at: SAMPLE_AT, orchestratorTurnId: null },
    sampleReply(history[1], 1, orchestrator),
  ]
}
