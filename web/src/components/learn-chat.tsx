import { ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import type { ModelChoice } from '@contracts/api'
import type { LearnObjective, LearnObjectiveState, LearnTopic } from '@contracts/learn'
import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { Button } from '@/components/ui/button'
import { PanelHeader } from '@/components/ui/panel-header'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import type { ChatTransport } from '@/lib/api'
import { readingColumn } from '@/lib/styles'
import { nextUpTopics, testedAgo } from '@/lib/topic-layout'
import { cn } from '@/lib/utils'

const HOME_EMPTY_MESSAGE = "Pick a topic on the map, or ask to add one - e.g. 'I want to learn Rust'."

const HOME_STARTERS = [
  'I want to learn machine learning',
  'Teach me how vaccines work',
  'Quiz me on world history',
] as const

const OBJECTIVE_STATE_LABEL: Record<LearnObjectiveState, string> = {
  untested: 'Untested',
  limited: 'Limited',
  proficient: 'Proficient',
}

export function TopicChat({
  scope,
  topic,
  topics,
  revision,
  running,
  orchestrator,
  offline,
  onBack,
  onSelectTopic,
  onError,
}: {
  scope: string
  topic: LearnTopic | undefined
  topics: LearnTopic[]
  revision: number
  running: boolean
  orchestrator: ModelChoice
  offline: boolean
  onBack: () => void
  onSelectTopic: (id: string) => void
  onError: (message: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [localError, setLocalError] = useState('')
  const chat = useFetched(signal => (offline ? Promise.resolve(null) : api.learnChat(scope, signal)), [scope, revision, offline])
  const transport: ChatTransport = useMemo(
    () => ({
      send: (text, id, attachments) => api.learnSend(scope, { text, id, attachments }),
      stop: () => api.learnStop(scope),
      retry: (turnId, settings) => api.learnRetry(scope, { turnId, settings }),
      configure: api.configure,
    }),
    [scope],
  )
  const activeTopic = topic ?? chat.data?.topic ?? undefined
  const entries = chat.data?.entries ?? []
  const objectives = chat.data?.objectives ?? []
  const isRunning = running || Boolean(chat.data?.running)
  const nextUp = useMemo(() => (activeTopic ? nextUpTopics(activeTopic, topics) : []), [activeTopic, topics])
  const leafObjectives = activeTopic?.subtopics.length === 0 ? objectives : []
  const reportError = (message: string) => {
    setLocalError(message)
    onError(message)
  }

  return (
    <>
      {activeTopic && <TopicHeader topic={activeTopic} onBack={onBack} />}
      {activeTopic && (leafObjectives.length > 0 || nextUp.length > 0) && (
        <ObjectivesAndNextUp
          key={activeTopic.id}
          objectives={leafObjectives}
          nextUp={nextUp}
          onSelectTopic={onSelectTopic}
        />
      )}
      <Conversation
        entries={entries}
        offline={offline}
        onError={reportError}
        transport={transport}
        emptyMessage={activeTopic ? 'Ask a question or request a quick check to get started.' : HOME_EMPTY_MESSAGE}
      >
        {!activeTopic && entries.length === 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Starter prompts">
            {HOME_STARTERS.map(prompt => (
              <Button key={prompt} variant="outline" size="sm" onClick={() => setDraft(prompt)}>
                {prompt}
              </Button>
            ))}
          </div>
        )}
      </Conversation>
      {(localError || chat.error) && (
        <Text as="p" size="xs" tone="destructive" role="alert" className="px-4">
          {localError || chat.error}
        </Text>
      )}
      <Composer
        orchestrator={orchestrator}
        running={isRunning}
        offline={offline}
        onError={reportError}
        transport={transport}
        label="Message Learn"
        value={draft}
        onChange={setDraft}
        placeholder={activeTopic ? `Ask about ${activeTopic.title}…` : 'What do you want to learn about?'}
      />
    </>
  )
}

function TopicHeader({ topic, onBack }: { topic: LearnTopic; onBack: () => void }) {
  const isParent = topic.subtopics.length > 0
  const breadth = topic.breadth ?? 0
  const depth = topic.depth ?? 0

  return (
    <PanelHeader
      title={topic.title}
      as="h1"
      onBack={onBack}
      backLabel="Back to home"
      className="py-1.5"
      trailing={
        <div className="flex shrink-0 items-center gap-2 py-1 max-md:py-2">
          {!isParent && topic.due && (
            <span className="inline-flex items-center gap-1 text-xs text-warning">
              <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
              Review due
            </span>
          )}
          <Text size="xs" tone="muted" className="tabular-nums">
            {isParent ? `Breadth ${breadth}% · Depth ${depth}` : `${topic.score ?? 0}/100`}
          </Text>
        </div>
      }
    >
      {isParent && (
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <span
            role="meter"
            aria-label="Breadth"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={breadth}
            className="h-1 overflow-hidden rounded-full bg-muted"
          >
            <span className="block h-full bg-muted-foreground/60" style={{ width: `${breadth}%` }} />
          </span>
          <span
            role="meter"
            aria-label="Depth"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={depth}
            className="h-1 overflow-hidden rounded-full bg-muted"
          >
            <span className="block h-full bg-primary" style={{ width: `${depth}%` }} />
          </span>
        </div>
      )}
    </PanelHeader>
  )
}

function ObjectivesAndNextUp({
  objectives,
  nextUp,
  onSelectTopic,
}: {
  objectives: LearnObjective[]
  nextUp: LearnTopic[]
  onSelectTopic: (id: string) => void
}) {
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 768)
  const [userToggled, setUserToggled] = useState(false)

  useEffect(() => {
    if (userToggled || typeof window === 'undefined') return
    const desktop = window.matchMedia('(min-width: 768px)')
    const sync = () => setOpen(desktop.matches)
    sync()
    desktop.addEventListener('change', sync)
    return () => desktop.removeEventListener('change', sync)
  }, [userToggled])

  const proficientCount = objectives.filter(item => item.state === 'proficient').length

  return (
    <div className="shrink-0 border-b px-4 py-1">
      <div className={readingColumn}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {objectives.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              className="-ml-1.5 px-1.5 text-muted-foreground hover:text-foreground"
              aria-expanded={open}
              onClick={() => {
                setUserToggled(true)
                setOpen(!open)
              }}
            >
              <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                <ChevronRight
                  className={cn(
                    'size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
                    open && 'rotate-90',
                  )}
                />
                Objectives · {proficientCount} of {objectives.length} proficient
              </span>
            </Button>
          )}
          {nextUp.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Text size="2xs" tone="muted" weight="medium">
                Next up
              </Text>
              {nextUp.map(item => (
                <Button key={item.id} variant="outline" size="xs" onClick={() => onSelectTopic(item.id)}>
                  {item.title}
                </Button>
              ))}
            </div>
          )}
        </div>
        {open && objectives.length > 0 && (
          <ul aria-label="Objectives" className="mt-0.5 max-h-24 divide-y divide-border/60 overflow-y-auto pr-1">
            {objectives.map(objective => (
              <ObjectiveRow key={objective.id} objective={objective} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function ObjectiveRow({ objective }: { objective: LearnObjective }) {
  return (
    <li className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0 flex-1">
        <Text as="div" size="sm">
          {objective.label}
        </Text>
        <Text as="p" size="xs" tone="muted">
          {objective.passBar}
        </Text>
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        {objective.due && (
          <span aria-label="Review due" title="Review due" className="inline-flex items-center gap-1 text-2xs text-warning">
            <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
            Due
          </span>
        )}
        {objective.lastTestedAt && (
          <Text size="2xs" tone="muted" className="tabular-nums">
            {testedAgo(objective.lastTestedAt)}
          </Text>
        )}
        <ObjectiveStateMark state={objective.state} />
      </div>
    </li>
  )
}

function ObjectiveStateMark({ state }: { state: LearnObjectiveState }) {
  const label = OBJECTIVE_STATE_LABEL[state]
  return (
    <span className="inline-flex items-center" title={label} data-objective-state={state}>
      <svg className="size-3.5 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
        {state === 'untested' && (
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-faint" />
        )}
        {state === 'limited' && (
          <>
            <circle cx="8" cy="8" r="6" fill="none" stroke="var(--app-accent)" strokeWidth="1.5" />
            <path d="M 8 2 A 6 6 0 0 0 8 14 Z" fill="var(--app-accent)" />
          </>
        )}
        {state === 'proficient' && <circle cx="8" cy="8" r="6" fill="var(--app-accent)" />}
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  )
}
