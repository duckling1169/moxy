import { useMemo } from 'react'

import type { LearnTopic } from '@contracts/learn'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ScoreBar } from '@/components/ui/score-bar'
import { SidebarSection } from '@/components/ui/sidebar-section'
import { Text } from '@/components/ui/text'
import { relativeTime } from '@/lib/format'
import { groupLearnTopics } from '@/lib/learn-sidebar'
import type { SidebarTopic } from '@/lib/learn-sidebar'
import { rowLabel, rows, selectedItem } from '@/lib/styles'
import { cn } from '@/lib/utils'

export default function LearnTopicList({
  topics,
  selectedTopicId,
  onSelectTopic,
}: {
  topics: LearnTopic[]
  selectedTopicId: string | null
  onSelectTopic: (topicId: string) => void
}) {
  const grouped = useMemo(() => groupLearnTopics(topics), [topics])
  if (grouped.total === 0) {
    return (
      <nav className="flex-1 overflow-auto p-2 max-md:px-3" aria-label="Topics">
        <EmptyState className="px-2 py-4" title="No topics yet" description="Ask Learn in chat to add a topic." />
      </nav>
    )
  }
  const untestedCount = grouped.untested.recent.length + grouped.untested.older.length
  const renderRow = (entry: SidebarTopic) => (
    <TopicRow
      key={entry.topic.id}
      entry={entry}
      selected={selectedTopicId === entry.topic.id}
      onOpen={() => onSelectTopic(entry.topic.id)}
    />
  )
  return (
    <nav className="flex-1 space-y-2.5 overflow-auto p-2 max-md:px-2.5" aria-label="Topics">
      <SidebarSection storageKey="learn:section:limited" label="Limited" count={grouped.limited.length}>
        {grouped.limited.map(renderRow)}
      </SidebarSection>
      <SidebarSection
        storageKey="learn:section:untested"
        defaultOpen={false}
        label="Untested"
        count={untestedCount}
        collapsedContent={expand =>
          grouped.untested.recent.length > 0 ? (
            <div className={rows}>
              {grouped.untested.recent.map(renderRow)}
              {grouped.untested.older.length > 0 && (
                <Button variant="ghost" size="xs" className="w-full justify-start px-2 text-faint max-md:min-h-9" onClick={expand}>
                  {grouped.untested.older.length} more
                </Button>
              )}
            </div>
          ) : null
        }
      >
        {grouped.untested.recent.map(renderRow)}
        {grouped.untested.older.map(renderRow)}
      </SidebarSection>
      <SidebarSection storageKey="learn:section:proficient" label="Proficient" count={grouped.proficient.length}>
        {grouped.proficient.map(renderRow)}
      </SidebarSection>
    </nav>
  )
}

function TopicRow({ entry, selected, onOpen }: { entry: SidebarTopic; selected: boolean; onOpen: () => void }) {
  const { topic, parentTitle } = entry
  const score = topic.score ?? 0
  const tip = parentTitle ? `${topic.title} · ${parentTitle} · ${score}/100` : `${topic.title} · ${score}/100`
  return (
    <Button
      variant="row"
      size="row"
      className={cn('flex-col items-stretch gap-1', selected && selectedItem)}
      title={tip}
      aria-current={selected || undefined}
      onClick={onOpen}
    >
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span className={rowLabel}>{topic.title}</span>
        {topic.lastChatAt && (
          <Text size="2xs" tone="faint" className="shrink-0 tabular-nums">
            {relativeTime(topic.lastChatAt)}
          </Text>
        )}
      </div>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <Text size="2xs" tone="faint" className="min-w-0 flex-1 truncate">
          {parentTitle ?? ''}
        </Text>
        <ScoreBar label={`${topic.title} score`} value={score} className="w-12" />
      </div>
    </Button>
  )
}
