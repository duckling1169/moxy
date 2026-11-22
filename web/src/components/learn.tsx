import { GitBranch, List, Search, Waypoints, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { ModelChoice } from '@contracts/api'
import { matchesTopic } from '@contracts/learn'
import type { LearnTopic } from '@contracts/learn'
import { TopicChat } from '@/components/learn-chat'
import { TopicGraph } from '@/components/topic-graph'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { Segmented } from '@/components/ui/segmented'
import { Text } from '@/components/ui/text'
import { useColumnWidth } from '@/hooks/use-column-width'
import { useStoredFlag } from '@/hooks/use-stored-state'
import { LEARN_SPLIT_BOUNDS, learnSplitMax } from '@/lib/pane-layout'
import { field, pane } from '@/lib/styles'
import { AREA_CREDIT } from '@/lib/topic-layout'
import { cn } from '@/lib/utils'

export type HiddenLearnPane = 'map' | 'chat' | ''

export function Learn({
  topics,
  homeRunning,
  revision,
  topicId,
  onSelectTopic,
  orchestrator,
  offline,
  hidden,
  onHide,
  onError,
}: {
  topics: LearnTopic[]
  homeRunning: boolean
  revision: number
  topicId: string | null
  onSelectTopic: (id: string | null) => void
  orchestrator: ModelChoice
  offline: boolean
  hidden: HiddenLearnPane
  onHide: (pane: HiddenLearnPane) => void
  onError: (message: string) => void
}) {
  const [visited, setVisited] = useState<string[]>(() => (topicId ? ['home', topicId] : ['home']))
  const [mode, setMode] = useState<'graph' | 'list'>('graph')
  const [showPrerequisites, setShowPrerequisites] = useStoredFlag('learn:prerequisites', false)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [containerHeight, setContainerHeight] = useState(0)
  const container = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const element = container.current
    if (!element) return
    const update = () => {
      if (element.clientHeight > 0) setContainerHeight(element.clientHeight)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const split = useColumnWidth('learn:split', { ...LEARN_SPLIT_BOUNDS, availableMax: learnSplitMax(containerHeight) })
  const sessions = topicId && !visited.includes(topicId) ? [...visited, topicId] : visited
  const select = (id: string) => {
    setVisited(current => (current.includes(id) ? current : [...current, id]))
    onSelectTopic(id)
    if (hidden === 'chat') onHide('')
  }
  const toggleSearch = () => {
    if (searchOpen && !query) {
      setSearchOpen(false)
      search.current?.blur()
      return
    }
    setSearchOpen(true)
    search.current?.focus()
  }
  const active = topicId ?? 'home'

  return (
    <div ref={container} className={cn(pane, 'flex overflow-hidden')}>
      <section
        aria-label="Map pane"
        className={cn('relative min-h-0 flex-col border-b', hidden === 'map' ? 'hidden' : 'flex')}
        style={{ flex: hidden === 'chat' ? '1 1 0' : `0 0 ${split.width}%` }}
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
          {mode === 'graph' && (
            <PanelToggle label="Show prerequisites" on={showPrerequisites} onClick={() => setShowPrerequisites(!showPrerequisites)}>
              <GitBranch />
            </PanelToggle>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-0.5">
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
              onBlur={event => {
                if (!query && !event.currentTarget.parentElement?.contains(event.relatedTarget)) setSearchOpen(false)
              }}
              className={cn(
                field,
                'h-8 transition-all duration-150 max-md:h-9 max-md:text-base motion-reduce:transition-none',
                searchOpen ? 'w-44 px-2 opacity-100 sm:w-56' : 'pointer-events-none w-0 border-0 p-0 opacity-0',
              )}
            />
            {searchOpen && query && (
              <Button
                variant="icon"
                size="icon"
                className="size-7 shrink-0 justify-center p-0 max-md:size-9 [&_svg]:size-3.5"
                aria-label="Clear search"
                title="Clear search"
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  setQuery('')
                  search.current?.focus()
                }}
              >
                <X />
              </Button>
            )}
            <PanelToggle label="Search topics" on={searchOpen} onClick={toggleSearch}>
              <Search />
            </PanelToggle>
          </div>
        </div>
        {mode === 'graph' ? (
          <TopicGraph topics={topics} selected={topicId} query={query} showPrerequisites={showPrerequisites} onSelect={select} />
        ) : (
          <TopicList topics={topics} query={query} selected={topicId} onSelect={select} />
        )}
        {hidden === '' && <ResizeHandle column={split} edge="right" axis="vertical" label="Resize map" onCollapse={() => onHide('map')} />}
      </section>
      <section aria-label="Chat pane" className={cn(pane, 'overflow-hidden', hidden === 'chat' ? 'hidden' : 'flex')}>
        {sessions.map(scope => {
          const item = scope === 'home' ? undefined : topics.find(topic => topic.id === scope)
          return (
            <div key={scope} className={cn(pane, 'overflow-hidden', active === scope ? 'flex' : 'hidden')}>
              <TopicChat
                scope={scope}
                topic={item}
                topics={topics}
                revision={revision}
                running={scope === 'home' ? homeRunning : Boolean(item?.running)}
                orchestrator={orchestrator}
                offline={offline}
                onBack={() => onSelectTopic(null)}
                onSelectTopic={select}
                onError={onError}
              />
            </div>
          )
        })}
      </section>
    </div>
  )
}

function TopicList({
  topics,
  query,
  selected,
  onSelect,
}: {
  topics: LearnTopic[]
  query: string
  selected: string | null
  onSelect: (id: string) => void
}) {
  const matched = topics.filter(topic => matchesTopic(topic, query)).sort((a, b) => a.title.localeCompare(b.title))
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <ul aria-label="Topics" className="space-y-0.5 px-3 py-1">
        {matched.map(topic => {
          const isParent = topic.subtopics.length > 0
          const score = topic.score ?? 0
          return (
            <li key={topic.id}>
              <Button
                variant="row"
                size="row"
                className={cn('gap-3 text-sm', selected === topic.id && 'bg-accent')}
                onClick={() => onSelect(topic.id)}
              >
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span data-topic-name className="truncate text-left">
                    {topic.title}
                  </span>
                  {topic.tags.length > 0 && (
                    <Text size="2xs" tone="faint" className="truncate">
                      {topic.tags.join(', ')}
                    </Text>
                  )}
                </span>
                {!isParent && topic.due && (
                  <span
                    aria-label="Review due"
                    title="Review due"
                    className="inline-flex shrink-0 items-center gap-1 text-2xs text-warning"
                  >
                    <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                    Due
                  </span>
                )}
                {isParent ? (
                  <Text size="xs" tone="muted" className="shrink-0 text-right tabular-nums">
                    Breadth {topic.breadth ?? 0}% · Depth {topic.depth ?? 0}
                  </Text>
                ) : (
                  <>
                    <span
                      role="meter"
                      aria-label={`${topic.title} score`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={score}
                      className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-muted"
                    >
                      <span className="block h-full bg-primary/70" style={{ width: `${score}%` }} />
                    </span>
                    <Text size="xs" tone="muted" className="w-6 shrink-0 text-right tabular-nums">
                      {score}
                    </Text>
                  </>
                )}
              </Button>
            </li>
          )
        })}
        {matched.length === 0 && (
          <li>
            <EmptyState className="px-2 py-4" description="No matching topics." />
          </li>
        )}
      </ul>
      <Text as="p" size="2xs" tone="muted" className="mt-auto px-3 py-2">
        {AREA_CREDIT}
      </Text>
    </div>
  )
}
