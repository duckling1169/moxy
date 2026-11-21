import type { Message, ModelChoice } from '@contracts/api'

export type Topic = {
  id: string
  title: string
  parents: string[]
  related: string[]
  tags: string[]
  score: number
  due?: boolean
  history?: [string, string]
}

const topic = (id: string, title: string, score: number, parents: string[] = [], tags: string[] = [], related: string[] = []): Topic => ({
  id,
  title,
  score,
  parents,
  tags,
  related,
})

export const initialTopics: Topic[] = [
  topic('programming', 'Programming', 0),
  {
    ...topic('python', 'Python', 0, ['programming']),
    history: [
      'How do generators save memory?',
      'They yield one value at a time instead of building a whole list. Try tracing a generator over three items.',
    ],
  },
  topic('pandas', 'pandas', 0, ['python'], ['data analysis']),
  topic('dataframes', 'DataFrames', 78, ['pandas'], ['data analysis']),
  { ...topic('groupby', 'groupby', 48, ['pandas'], ['data analysis']), due: true },
  topic('joins', 'Merging and joins', 62, ['pandas'], ['data analysis'], ['sql']),
  topic('tensorflow', 'TensorFlow', 0, ['python', 'ai']),
  topic('tf-data', 'tf.data pipelines', 18, ['tensorflow']),
  topic('keras', 'Keras layers', 32, ['tensorflow']),
  topic('decorators', 'Decorators', 72, ['python']),
  topic('generators', 'Generators', 80, ['python']),
  topic('typing', 'Typing', 88, ['python'], [], ['typescript']),
  topic('typescript', 'TypeScript', 0, ['programming']),
  topic('generics', 'Generics', 85, ['typescript']),
  topic('unions', 'Discriminated unions', 92, ['typescript']),
  topic('react', 'React', 0, ['typescript']),
  topic('hooks', 'Hooks', 90, ['react']),
  topic('rendering', 'Rendering and state', 76, ['react']),
  topic('systems', 'Systems', 0, ['programming']),
  topic('concurrency', 'Concurrency', 56, ['systems']),
  topic('memory', 'Memory ownership', 22, ['systems']),
  topic('ai', 'AI', 0),
  {
    ...topic('pytorch', 'PyTorch', 0, ['ai', 'python']),
    history: [
      'What does autograd keep track of?',
      'It records operations on tensors so it can work backward through the computation and calculate gradients.',
    ],
  },
  topic('tensors', 'Tensors', 74, ['pytorch'], [], ['linear-algebra', 'tensorflow']),
  { ...topic('autograd', 'Autograd', 42, ['pytorch']), due: true },
  topic('module', 'nn.Module', 64, ['pytorch']),
  topic('training', 'Training loop', 51, ['pytorch'], [], ['optimization']),
  topic('transformers', 'Transformers', 0, ['ai']),
  topic('attention', 'Attention', 38, ['transformers'], [], ['matrices']),
  topic('embeddings', 'Embeddings', 67, ['transformers'], [], ['vectors']),
  topic('evaluation', 'Model evaluation', 46, ['ai'], [], ['statistics']),
  topic('math', 'Math', 0),
  topic('linear-algebra', 'Linear algebra', 0, ['math']),
  topic('vectors', 'Vectors', 86, ['linear-algebra']),
  topic('matrices', 'Matrices', 71, ['linear-algebra']),
  { ...topic('eigenvalues', 'Eigenvalues', 39, ['linear-algebra']), due: true },
  topic('probability', 'Probability', 0, ['math']),
  {
    ...topic('bayes', 'Bayes’ theorem', 57, ['probability']),
    due: true,
    history: [
      'Why does the prior matter?',
      'A rare condition can produce fewer true positives than false positives. Compare both groups with the probability example.',
    ],
  },
  topic('conditional', 'Conditional probability', 65, ['probability']),
  topic('markov', 'Markov chains', 33, ['probability'], [], ['eigenvalues']),
  topic('statistics', 'Statistics', 0, ['math', 'probability']),
  topic('distributions', 'Distributions', 69, ['statistics']),
  topic('inference', 'Statistical inference', 27, ['statistics'], [], ['bayes']),
  topic('calculus', 'Calculus', 0, ['math']),
  topic('gradients', 'Gradients', 60, ['calculus'], [], ['autograd']),
  topic('optimization', 'Optimization', 44, ['calculus'], [], ['training']),
  topic('databases', 'Databases', 0, ['programming']),
  topic('sql', 'SQL', 84, ['databases']),
  topic('indexes', 'Indexes', 63, ['databases']),
  topic('networks', 'Networks', 0, ['systems']),
  topic('http', 'HTTP', 88, ['networks']),
  topic('tcp', 'TCP', 0, ['networks']),
]

export function topicScore(topic: Topic, topics: Topic[]): number {
  const children = topics.filter(item => item.parents.includes(topic.id))
  return children.length
    ? Math.round(children.reduce((total, child) => total + topicScore(child, topics), 0) / children.length)
    : topic.score
}

export function matchesTopic(topic: Topic, query: string) {
  return [topic.title, ...topic.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase())
}

export function topicRequest(text: string, topics: Topic[]): { added: Topic[]; reply: string } {
  const request = text.match(/(?:learn|study|explore|understand)\s+(.+?)[.!?]*$/i)
  const rawTitle = request?.[1]?.trim()
  if (!rawTitle) return { added: [], reply: 'What topic would you like to learn? Try “I want to learn Rust”.' }
  const title = rawTitle.slice(0, 80)
  const existing = topics.find(item => item.title.toLowerCase() === title.toLowerCase())
  if (existing) return { added: [], reply: `${existing.title} is already on your map. Select it to continue its chat.` }
  const parent = /math|geometry|algebra|calculus/i.test(title)
    ? 'math'
    : /neural|machine learning|llm|ai\b/i.test(title)
      ? 'ai'
      : 'programming'
  const parentTitle = topics.find(item => item.id === parent)?.title ?? parent
  const id = crypto.randomUUID()
  const micro = /rust/i.test(title)
    ? ['Ownership and borrowing', 'Pattern matching']
    : [`${title}: fundamentals`, `${title}: first example`]
  return {
    added: [topic(id, title, 0, [parent]), ...micro.map(name => topic(crypto.randomUUID(), name, 0, [id], [title]))],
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

export function sampleHistory(topic: Topic | undefined, orchestrator: ModelChoice): Message[] {
  if (!topic) return []
  if (!topic.history) return [sampleReply(`What would you like to understand about ${topic.title}?`, 0, orchestrator)]
  return [
    { role: 'user', inboxId: 0, source: 'sample', text: topic.history[0], at: new Date().toISOString(), orchestratorTurnId: null },
    sampleReply(topic.history[1], 1, orchestrator),
  ]
}
