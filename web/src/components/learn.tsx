import { List, Search, Waypoints } from 'lucide-react'
import { useRef, useState } from 'react'

import type { Message, ModelChoice } from '@contracts/api'
import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { TopicGraph } from '@/components/topic-graph'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { useColumnWidth } from '@/hooks/use-column-width'
import { initialTopics, matchesTopic, sampleHistory, sampleReply, topicRequest, topicScore } from '@/lib/learn-data'
import type { Topic } from '@/lib/learn-data'
import { field, pane } from '@/lib/styles'
import { cn } from '@/lib/utils'

export type HiddenLearnPane = 'map' | 'chat' | ''

export function Learn({
  orchestrator,
  hidden,
  onHide,
}: {
  orchestrator: ModelChoice
  hidden: HiddenLearnPane
  onHide: (pane: HiddenLearnPane) => void
}) {
  const [topics, setTopics] = useState(initialTopics)
  const [selected, setSelected] = useState<string | null>(null)
  const [sessions, setSessions] = useState<string[]>(['home'])
  const [mode, setMode] = useState<'graph' | 'list'>('graph')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const split = useColumnWidth('preview:learn:split', { initial: 67, min: 20, max: 85 })
  const select = (id: string) => {
    setSelected(id)
    setSessions(current => (current.includes(id) ? current : [...current, id]))
    if (hidden === 'chat') onHide('')
  }
  const create = (text: string) => {
    const result = topicRequest(text, topics)
    if (result.added.length) setTopics(current => [...current, ...result.added])
    return result.reply
  }
  const active = selected ?? 'home'
  return (
    <div className={cn(pane, 'flex')}>
      <section
        aria-label="Map pane"
        className={cn('relative min-h-0 flex-col border-b', hidden === 'map' ? 'hidden' : 'flex')}
        style={{
          flex: hidden === 'chat' ? '1 1 0' : `0 0 ${split.width}%`,
          maxHeight: hidden === 'chat' ? undefined : 'calc(100% - 230px)',
        }}
      >
        <div className="flex shrink-0 items-center gap-1 px-3 py-1">
          <Segmented
            label="Topic view"
            options={['graph', 'list'] as const}
            value={mode}
            onChange={setMode}
            labels={{
              graph: <Waypoints className="size-4" />,
              list: <List className="size-4" />,
            }}
          />
          <div className="ml-auto flex min-w-0 items-center">
            <input
              ref={search}
              type="search"
              aria-label="Search topics"
              placeholder="Topics and tags"
              value={query}
              tabIndex={searchOpen ? 0 : -1}
              aria-hidden={!searchOpen}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setSearchOpen(false)
                  event.currentTarget.blur()
                }
              }}
              onBlur={() => {
                if (!query) setSearchOpen(false)
              }}
              className={cn(
                field,
                'h-8 transition-all duration-150 motion-reduce:transition-none',
                searchOpen ? 'w-36 px-2 opacity-100' : 'pointer-events-none w-0 border-0 p-0 opacity-0',
              )}
            />
            <PanelToggle
              label="Search topics"
              on={searchOpen}
              onClick={() => {
                setSearchOpen(true)
                search.current?.focus()
              }}
            >
              <Search />
            </PanelToggle>
          </div>
        </div>
        {mode === 'graph' ? (
          <TopicGraph topics={topics} selected={selected} query={query} onSelect={select} />
        ) : (
          <ul aria-label="Topics" className="min-h-0 flex-1 overflow-auto px-3">
            {topics
              .filter(topic => matchesTopic(topic, query))
              .sort((a, b) => a.title.localeCompare(b.title))
              .map(topic => {
                const score = topicScore(topic, topics)
                return (
                  <li key={topic.id}>
                    <Button
                      variant="ghost"
                      className={cn('w-full gap-3 px-2 py-2 text-sm', selected === topic.id && 'bg-accent')}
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
                        aria-valuenow={score}
                        className="h-1 w-16 overflow-hidden rounded-full bg-muted"
                      >
                        <span className="block h-full bg-primary/60" style={{ width: `${score}%` }} />
                      </span>
                      <Text size="xs" tone="muted" className="w-6 text-right tabular-nums">
                        {score}
                      </Text>
                    </Button>
                  </li>
                )
              })}
            {!topics.some(topic => matchesTopic(topic, query)) && (
              <li className="p-3 text-sm text-muted-foreground">No matching topics.</li>
            )}
          </ul>
        )}
        {hidden === '' && <ResizeHandle column={split} edge="right" axis="vertical" label="Resize map" onCollapse={() => onHide('map')} />}
      </section>
      <section aria-label="Chat pane" className={cn(pane, hidden === 'chat' ? 'hidden' : 'flex')}>
        {sessions.map(id => (
          <div key={id} className={cn(pane, active === id ? 'flex' : 'hidden')}>
            <TopicChat
              topic={topics.find(topic => topic.id === id)}
              topics={topics}
              orchestrator={orchestrator}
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
  orchestrator,
  onBack,
  onCreate,
}: {
  topic: Topic | undefined
  topics: Topic[]
  orchestrator: ModelChoice
  onBack: () => void
  onCreate: (text: string) => string
}) {
  const [entries, setEntries] = useState(() => sampleHistory(topic, orchestrator))
  const [files, setFiles] = useState<Record<number, File[]>>({})
  const [error, setError] = useState('')
  const send = (text: string, attached: File[]) => {
    const id = entries.length + 1
    const user: Message = {
      role: 'user',
      inboxId: id,
      source: `preview-${id}`,
      text,
      at: new Date().toISOString(),
      orchestratorTurnId: null,
    }
    setFiles(current => ({ ...current, [id]: attached }))
    const reply = sampleReply(
      topic ? `Let’s explore ${topic.title}. What would you predict in a small example, and why?` : onCreate(text),
      id,
      orchestrator,
    )
    setEntries(current => [...current, user, reply])
  }
  return (
    <>
      {topic && (
        <header className="flex shrink-0 items-center gap-2 px-4 py-1.5">
          <Button variant="ghost" className="shrink-0 text-xs" onClick={onBack}>
            Back to home
          </Button>
          <Text as="h1" size="sm" weight="medium" className="min-w-0 truncate">
            {topic.title}
          </Text>
          <Text size="xs" tone="muted" className="ml-auto shrink-0">
            {topicScore(topic, topics)}/100
          </Text>
        </header>
      )}
      <Conversation entries={entries} offline={false} onError={setError} localFiles={files} emptyMessage={null}>
        {topic?.id === 'bayes' && <BayesVisualization />}
      </Conversation>
      {error && (
        <Text as="p" size="xs" tone="destructive" role="alert" className="px-4">
          {error}
        </Text>
      )}
      <Composer
        orchestrator={orchestrator}
        running={false}
        offline={false}
        onError={setError}
        preview={{ onSend: send }}
        placeholder={topic ? `Ask about ${topic.title}…` : 'What do you want to learn about?'}
      />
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
      <Text as="p" tone="muted">
        Assume 90% sensitivity and a 10% false positive rate.
      </Text>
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
