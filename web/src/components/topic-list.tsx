import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react'

import type { LearnTopic } from '@contracts/learn'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelToggle } from '@/components/ui/panel-toggle'
import { ScoreBar } from '@/components/ui/score-bar'
import { Text } from '@/components/ui/text'
import { AREA_CREDIT } from '@/lib/topic-layout'
import { selectedItem } from '@/lib/styles'
import { filterAndSortTopics, TOPIC_SORT_OPTIONS, TOPIC_STATUS_OPTIONS } from '@/lib/topic-list'
import type { SortDirection, TopicKindFilter, TopicSortKey, TopicStatusFilter } from '@/lib/topic-list'
import { cn } from '@/lib/utils'

export function TopicSortControls({
  sort,
  direction,
  onSortChange,
  onToggleDirection,
}: {
  sort: TopicSortKey
  direction: SortDirection
  onSortChange: (sort: TopicSortKey) => void
  onToggleDirection: () => void
}) {
  const currentLabel = TOPIC_SORT_OPTIONS.find(option => option.value === sort)?.label ?? 'Recent'
  const directionLabel = direction === 'desc' ? 'High first' : 'Low first'
  return (
    <div className="flex items-center gap-0.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="rounded-full px-2.5 text-muted-foreground hover:text-foreground max-md:min-h-9"
            aria-label={`Sort by ${currentLabel}`}
            title="Sort topics"
          >
            <span>{currentLabel}</span>
            <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-36">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sort} onValueChange={value => onSortChange(value as TopicSortKey)}>
            {TOPIC_SORT_OPTIONS.map(option => (
              <DropdownMenuRadioItem key={option.value} value={option.value} className="max-md:py-2.5">
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <PanelToggle label={`Sort order: ${directionLabel}`} on={direction === 'asc'} onClick={onToggleDirection} className="rounded-full">
        {direction === 'desc' ? <ArrowDown /> : <ArrowUp />}
      </PanelToggle>
    </div>
  )
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="xs"
      aria-pressed={active}
      className={cn(
        'shrink-0 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground max-md:min-h-8 max-md:px-1.5',
        active && selectedItem,
      )}
      onClick={onClick}
    >
      {label}
    </Button>
  )
}

export function TopicList({
  topics,
  query,
  selected,
  sort,
  direction,
  statuses,
  kind,
  onToggleStatus,
  onToggleKind,
  onSelect,
}: {
  topics: LearnTopic[]
  query: string
  selected: string | null
  sort: TopicSortKey
  direction: SortDirection
  statuses: ReadonlySet<TopicStatusFilter>
  kind: TopicKindFilter
  onToggleStatus: (status: TopicStatusFilter) => void
  onToggleKind: (kind: Exclude<TopicKindFilter, 'all'>) => void
  onSelect: (id: string) => void
}) {
  const matched = filterAndSortTopics(topics, { query, statuses, kind, sort, direction })
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="group"
        aria-label="Filter topics"
        className="flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-1 max-md:gap-0.5 max-md:px-2"
      >
        {TOPIC_STATUS_OPTIONS.map(option => (
          <FilterChip
            key={option.value}
            label={option.label}
            active={statuses.has(option.value)}
            onClick={() => onToggleStatus(option.value)}
          />
        ))}
        <span className="mx-0.5 h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
        <FilterChip label="Leaves only" active={kind === 'leaves'} onClick={() => onToggleKind('leaves')} />
        <FilterChip label="Parents only" active={kind === 'parents'} onClick={() => onToggleKind('parents')} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <ul aria-label="Topics" className="space-y-0.5 px-3 py-1">
          {matched.map(topic => (
            <TopicListRow key={topic.id} topic={topic} selected={selected === topic.id} onSelect={onSelect} />
          ))}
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
    </div>
  )
}

function TopicListRow({ topic, selected, onSelect }: { topic: LearnTopic; selected: boolean; onSelect: (id: string) => void }) {
  const isParent = topic.subtopics.length > 0
  const score = topic.score ?? 0
  return (
    <li>
      <Button
        variant="row"
        size="row"
        className={cn('gap-3 text-sm', selected && selectedItem)}
        aria-current={selected || undefined}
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
          <span aria-label="Review due" title="Review due" className="inline-flex shrink-0 items-center gap-1 text-2xs text-warning">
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
            <ScoreBar label={`${topic.title} score`} value={score} />
            <Text size="xs" tone="muted" className="w-6 shrink-0 text-right tabular-nums">
              {score}
            </Text>
          </>
        )}
      </Button>
    </li>
  )
}
