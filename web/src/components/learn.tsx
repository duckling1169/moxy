import { GitBranch, List, Search, Waypoints, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { ModelChoice } from '@contracts/api'
import type { LearnTopic } from '@contracts/learn'
import { TopicChat } from '@/components/learn-chat'
import { TopicList, TopicSortControls } from '@/components/topic-list'
import { TopicMap } from '@/components/topic-map'
import { Button } from '@/components/ui/button'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { ResizeHandle } from '@/components/ui/resize-handle'
import { Segmented } from '@/components/ui/segmented'
import { useColumnWidth } from '@/hooks/use-column-width'
import { useStoredFlag } from '@/hooks/use-stored-state'
import { LEARN_SPLIT_BOUNDS, learnSplitMax } from '@/lib/pane-layout'
import { field, pane } from '@/lib/styles'
import type { SortDirection, TopicKindFilter, TopicSortKey, TopicStatusFilter } from '@/lib/topic-list'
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
  const [mode, setMode] = useState<'map' | 'list'>('map')
  const [showPrerequisites, setShowPrerequisites] = useStoredFlag('learn:prerequisites', false)
  const [sort, setSort] = useState<TopicSortKey>('recent')
  const [direction, setDirection] = useState<SortDirection>('desc')
  const [statuses, setStatuses] = useState<ReadonlySet<TopicStatusFilter>>(() => new Set())
  const [kind, setKind] = useState<TopicKindFilter>('all')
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
            options={['map', 'list'] as const}
            value={mode}
            onChange={setMode}
            labels={{
              map: <Waypoints className="size-4" />,
              list: <List className="size-4" />,
            }}
          />
          {mode === 'map' ? (
            <PanelToggle label="Show prerequisites" on={showPrerequisites} onClick={() => setShowPrerequisites(!showPrerequisites)}>
              <GitBranch />
            </PanelToggle>
          ) : (
            <TopicSortControls
              sort={sort}
              direction={direction}
              onSortChange={setSort}
              onToggleDirection={() => setDirection(current => (current === 'desc' ? 'asc' : 'desc'))}
            />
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
        {mode === 'map' ? (
          <TopicMap topics={topics} selected={topicId} query={query} showPrerequisites={showPrerequisites} onSelect={select} />
        ) : (
          <TopicList
            topics={topics}
            query={query}
            selected={topicId}
            sort={sort}
            direction={direction}
            statuses={statuses}
            kind={kind}
            onToggleStatus={status =>
              setStatuses(current => {
                const next = new Set(current)
                if (next.has(status)) next.delete(status)
                else next.add(status)
                return next
              })
            }
            onToggleKind={next => setKind(current => (current === next ? 'all' : next))}
            onSelect={select}
          />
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
