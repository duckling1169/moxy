import { useEffect, useRef, useState } from 'react'

import type { ConversationEntry, LeaderSettings } from '@contracts/api'
import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { initialTopics, matchesTopic, sampleHistory, sampleReply, topicRequest, topicScore } from '@/components/learn-preview-data'
import type { Topic } from '@/components/learn-preview-data'
import { ResizeHandle, useColumnWidth } from '@/components/resize-handle'
import { TopicGraph } from '@/components/topic-graph'
import { useStoredState } from '@/lib/stored'
import { ghost } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function LearnPreview({ leader }: { leader: LeaderSettings }) {
  const [topics, setTopics] = useState(initialTopics)
  const [selected, setSelected] = useState<string | null>(null)
  const [sessions, setSessions] = useState<string[]>(['home'])
  const [mode, setMode] = useState<'graph' | 'list'>('graph')
  const [query, setQuery] = useState('')
  const [hidden, setHidden] = useStoredState<'map' | 'chat' | ''>('preview:learn:hidden', value =>
    value === 'map' || value === 'chat' ? value : '',
  )
  const split = useColumnWidth('preview:learn:split', 67, 20, 85)
  const container = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(600)
  useEffect(() => {
    const element = container.current
    if (!element) return
    const observer = new ResizeObserver(() => setHeight(element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const select = (id: string) => {
    setSelected(id)
    setSessions(current => (current.includes(id) ? current : [...current, id]))
    if (hidden === 'chat') setHidden('')
  }
  const create = (text: string) => {
    const result = topicRequest(text, topics)
    if (result.added.length) setTopics(current => [...current, ...result.added])
    return result.reply
  }
  const active = selected ?? 'home'
  return (
    <div ref={container} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-1 text-xs">
        <span className="mr-auto text-muted-foreground">{topics.length} topics</span>
        <button type="button" className={ghost} onClick={() => setHidden(hidden === 'map' ? '' : 'map')}>
          {hidden === 'map' ? 'Show map' : 'Hide map'}
        </button>
        <button type="button" className={ghost} onClick={() => setHidden(hidden === 'chat' ? '' : 'chat')}>
          {hidden === 'chat' ? 'Show chat' : 'Hide chat'}
        </button>
      </div>
      <section
        aria-label="Map pane"
        className={cn('relative min-h-0 flex-col border-b', hidden === 'map' ? 'hidden' : 'flex')}
        style={{
          flex: hidden === 'chat' ? '1 1 0' : `0 0 ${split.width}%`,
          maxHeight: hidden === 'chat' ? undefined : 'calc(100% - 230px)',
        }}
      >
        <div className="flex shrink-0 items-center gap-1 px-3 py-1">
          {(['graph', 'list'] as const).map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              className={cn(ghost, 'px-2 text-sm', mode !== value && 'text-muted-foreground')}
              onClick={() => setMode(value)}
            >
              {value === 'graph' ? 'Graph' : 'List'}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted-foreground">Score 0–100</span>
        </div>
        {mode === 'graph' ? (
          <TopicGraph topics={topics} selected={selected} query={query} onSelect={select} />
        ) : (
          <ul aria-label="Topics" className="min-h-0 flex-1 overflow-auto px-3">
            {topics
              .filter(topic => matchesTopic(topic, query))
              .sort((a, b) => a.title.localeCompare(b.title))
              .map(topic => (
                <li key={topic.id}>
                  <button
                    type="button"
                    className={cn(ghost, 'w-full gap-3 px-2 py-2 text-sm', selected === topic.id && 'bg-accent')}
                    onClick={() => select(topic.id)}
                  >
                    <span data-topic-name className="min-w-0 flex-1 truncate text-left">
                      {topic.title}
                    </span>
                    {topic.due && <span aria-label="Review due" title="Review due" className="size-1.5 rounded-full bg-warning" />}
                    <span
                      role="meter"
                      aria-label={`${topic.title} score`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={topicScore(topic, topics)}
                      className="h-1 w-16 overflow-hidden rounded-full bg-muted"
                    >
                      <span className="block h-full bg-foreground/60" style={{ width: `${topicScore(topic, topics)}%` }} />
                    </span>
                    <span className="w-6 text-right text-xs tabular-nums text-muted-foreground">{topicScore(topic, topics)}</span>
                  </button>
                </li>
              ))}
            {!topics.some(topic => matchesTopic(topic, query)) && (
              <li className="p-3 text-sm text-muted-foreground">No matching topics.</li>
            )}
          </ul>
        )}
        <div className="shrink-0 px-3 py-2">
          <input
            type="search"
            aria-label="Search topics"
            placeholder="Search topics and tags"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="h-8 w-full rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
        {hidden === '' && (
          <ResizeHandle
            column={split}
            edge="right"
            axis="vertical"
            extent={Math.max(1, height / 100)}
            label="Resize map"
            onCollapse={() => setHidden('map')}
          />
        )}
      </section>
      <section aria-label="Chat pane" className={cn('min-h-0 flex-1 flex-col', hidden === 'chat' ? 'hidden' : 'flex')}>
        {sessions.map(id => (
          <div key={id} className={cn('min-h-0 flex-1 flex-col', active === id ? 'flex' : 'hidden')}>
            <TopicChat
              topic={topics.find(topic => topic.id === id)}
              topics={topics}
              leader={leader}
              onBack={() => setSelected(null)}
              onCreate={create}
            />
          </div>
        ))}
      </section>
    </div>
  )
}

function TopicChat({
  topic,
  topics,
  leader,
  onBack,
  onCreate,
}: {
  topic: Topic | undefined
  topics: Topic[]
  leader: LeaderSettings
  onBack: () => void
  onCreate: (text: string) => string
}) {
  const [entries, setEntries] = useState(() => sampleHistory(topic, leader))
  const [files, setFiles] = useState<Record<number, File[]>>({})
  const [error, setError] = useState('')
  const send = (text: string, attached: File[]) => {
    const id = entries.length + 1
    const user: ConversationEntry = {
      type: 'user',
      inboxId: id,
      source: `preview-${id}`,
      text,
      at: new Date().toISOString(),
      leaderTurnId: null,
    }
    setFiles(current => ({ ...current, [id]: attached }))
    const reply = sampleReply(
      topic ? `Let’s explore ${topic.title}. What would you predict in a small example, and why?` : onCreate(text),
      id,
      leader,
    )
    setEntries(current => [...current, user, reply])
  }
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 px-4 py-1.5">
        {topic && (
          <button type="button" className={cn(ghost, 'shrink-0 text-xs')} onClick={onBack}>
            Back to home
          </button>
        )}
        <h1 className="min-w-0 truncate text-sm font-medium">{topic?.title ?? 'What do you want to learn?'}</h1>
        {topic && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{topicScore(topic, topics)}/100</span>}
      </header>
      <Conversation entries={entries} offline={false} onError={setError} localFiles={files}>
        {topic?.id === 'bayes' && <BayesVisualization />}
      </Conversation>
      {error && (
        <p role="alert" className="px-4 text-xs text-destructive">
          {error}
        </p>
      )}
      <Composer leader={leader} running={false} offline={false} onError={setError} preview={{ onSend: send }} />
    </>
  )
}

function BayesVisualization() {
  const [prior, setPrior] = useState(1)
  const positiveWith = prior * 0.9
  const positiveWithout = (100 - prior) * 0.1
  const posterior = (positiveWith / (positiveWith + positiveWithout)) * 100
  return (
    <section className="space-y-3 rounded-md border p-4 text-sm" aria-label="Bayes probability example">
      <strong>How a positive test changes probability</strong>
      <p className="text-muted-foreground">Assume 90% sensitivity and a 10% false positive rate.</p>
      <label className="block">
        Prior probability: {prior}%
        <input
          className="mt-2 block w-full"
          type="range"
          min="1"
          max="50"
          value={prior}
          onChange={event => setPrior(Number(event.target.value))}
          aria-label="Prior probability"
        />
      </label>
      <p>
        Expected positives: {positiveWith.toFixed(1)} with the condition and {positiveWithout.toFixed(1)} without it per 100 people.
      </p>
      <div className="h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full bg-foreground" style={{ width: `${posterior}%` }} />
      </div>
      <p>
        Probability of the condition after a positive test: <strong>{Number(posterior.toFixed(1))}%</strong>.
      </p>
    </section>
  )
}
