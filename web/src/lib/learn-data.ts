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

type TopicSpec = { score?: number; parents?: string[]; tags?: string[]; related?: string[]; due?: boolean; history?: [string, string] }

const topic = (id: string, title: string, spec: TopicSpec = {}): Topic => ({
  id,
  title,
  score: spec.score ?? 0,
  parents: spec.parents ?? [],
  tags: spec.tags ?? [],
  related: spec.related ?? [],
  ...(spec.due ? { due: true } : {}),
  ...(spec.history ? { history: spec.history } : {}),
})

export const initialTopics: Topic[] = [
  topic('programming', 'Programming'),
  topic('python', 'Python', {
    parents: ['programming'],
    history: [
      'How do generators save memory?',
      'They yield one value at a time instead of building a whole list. Try tracing a generator over three items.',
    ],
  }),
  topic('pandas', 'pandas', { parents: ['python'], tags: ['data analysis'] }),
  topic('dataframes', 'DataFrames', { score: 78, parents: ['pandas'], tags: ['data analysis'] }),
  topic('groupby', 'groupby', { score: 48, parents: ['pandas'], tags: ['data analysis'], due: true }),
  topic('joins', 'Merging and joins', { score: 62, parents: ['pandas'], tags: ['data analysis'], related: ['sql'] }),
  topic('tensorflow', 'TensorFlow', { parents: ['python', 'ai'] }),
  topic('tf-data', 'tf.data pipelines', { score: 18, parents: ['tensorflow'] }),
  topic('keras', 'Keras layers', { score: 32, parents: ['tensorflow'] }),
  topic('decorators', 'Decorators', { score: 72, parents: ['python'] }),
  topic('generators', 'Generators', { score: 80, parents: ['python'] }),
  topic('typing', 'Typing', { score: 88, parents: ['python'], related: ['typescript'] }),
  topic('typescript', 'TypeScript', { parents: ['programming'] }),
  topic('generics', 'Generics', { score: 85, parents: ['typescript'] }),
  topic('unions', 'Discriminated unions', { score: 92, parents: ['typescript'] }),
  topic('react', 'React', { parents: ['typescript'] }),
  topic('hooks', 'Hooks', { score: 90, parents: ['react'] }),
  topic('rendering', 'Rendering and state', { score: 76, parents: ['react'] }),
  topic('systems', 'Systems', { parents: ['programming'] }),
  topic('concurrency', 'Concurrency', { score: 56, parents: ['systems'] }),
  topic('memory', 'Memory ownership', { score: 22, parents: ['systems'] }),
  topic('ai', 'AI'),
  topic('pytorch', 'PyTorch', {
    parents: ['ai', 'python'],
    history: [
      'What does autograd keep track of?',
      'It records operations on tensors so it can work backward through the computation and calculate gradients.',
    ],
  }),
  topic('tensors', 'Tensors', { score: 74, parents: ['pytorch'], related: ['linear-algebra', 'tensorflow'] }),
  topic('autograd', 'Autograd', { score: 42, parents: ['pytorch'], due: true }),
  topic('module', 'nn.Module', { score: 64, parents: ['pytorch'] }),
  topic('training', 'Training loop', { score: 51, parents: ['pytorch'], related: ['optimization'] }),
  topic('transformers', 'Transformers', { parents: ['ai'] }),
  topic('attention', 'Attention', { score: 38, parents: ['transformers'], related: ['matrices'] }),
  topic('embeddings', 'Embeddings', { score: 67, parents: ['transformers'], related: ['vectors'] }),
  topic('evaluation', 'Model evaluation', { score: 46, parents: ['ai'], related: ['statistics'] }),
  topic('math', 'Math'),
  topic('linear-algebra', 'Linear algebra', { parents: ['math'] }),
  topic('vectors', 'Vectors', { score: 86, parents: ['linear-algebra'] }),
  topic('matrices', 'Matrices', { score: 71, parents: ['linear-algebra'] }),
  topic('eigenvalues', 'Eigenvalues', { score: 39, parents: ['linear-algebra'], due: true }),
  topic('probability', 'Probability', { parents: ['math'] }),
  topic('bayes', "Bayes' theorem", {
    score: 57,
    parents: ['probability'],
    due: true,
    history: [
      'Why does the prior matter?',
      'A rare condition can produce fewer true positives than false positives. Compare both groups with the probability example.',
    ],
  }),
  topic('conditional', 'Conditional probability', { score: 65, parents: ['probability'] }),
  topic('markov', 'Markov chains', { score: 33, parents: ['probability'], related: ['eigenvalues'] }),
  topic('statistics', 'Statistics', { parents: ['math', 'probability'] }),
  topic('distributions', 'Distributions', { score: 69, parents: ['statistics'] }),
  topic('inference', 'Statistical inference', { score: 27, parents: ['statistics'], related: ['bayes'] }),
  topic('calculus', 'Calculus', { parents: ['math'] }),
  topic('gradients', 'Gradients', { score: 60, parents: ['calculus'], related: ['autograd'] }),
  topic('optimization', 'Optimization', { score: 44, parents: ['calculus'], related: ['training'] }),
  topic('databases', 'Databases', { parents: ['programming'] }),
  topic('sql', 'SQL', { score: 84, parents: ['databases'] }),
  topic('indexes', 'Indexes', { score: 63, parents: ['databases'] }),
  topic('networks', 'Networks', { parents: ['systems'] }),
  topic('http', 'HTTP', { score: 88, parents: ['networks'] }),
  topic('tcp', 'TCP', { parents: ['networks'] }),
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

function parentCategory(title: string): string {
  if (/math|geometry|algebra|calculus/i.test(title)) return 'math'
  if (/neural|machine learning|llm|ai\b/i.test(title)) return 'ai'
  return 'programming'
}

export function topicRequest(text: string, topics: Topic[]): { added: Topic[]; reply: string } {
  const request = text.match(/(?:learn|study|explore|understand)\s+(.+?)[.!?]*$/i)
  const rawTitle = request?.[1]?.trim()
  if (!rawTitle) return { added: [], reply: 'What topic would you like to learn? Try “I want to learn Rust”.' }
  const title = rawTitle.slice(0, 80)
  const existing = topics.find(item => item.title.toLowerCase() === title.toLowerCase())
  if (existing) return { added: [], reply: `${existing.title} is already on your map. Select it to continue its chat.` }
  const parent = parentCategory(title)
  const parentTitle = topics.find(item => item.id === parent)?.title ?? parent
  const id = crypto.randomUUID()
  const micro = /rust/i.test(title)
    ? ['Ownership and borrowing', 'Pattern matching']
    : [`${title}: fundamentals`, `${title}: first example`]
  return {
    added: [
      topic(id, title, { parents: [parent] }),
      ...micro.map(name => topic(crypto.randomUUID(), name, { parents: [id], tags: [title] })),
    ],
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
