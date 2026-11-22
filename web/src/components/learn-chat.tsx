import { useState } from 'react'

import type { Message, ModelChoice } from '@contracts/api'
import { Composer } from '@/components/composer'
import { Conversation } from '@/components/conversation'
import { PanelHeader } from '@/components/ui/panel-header'
import { Text } from '@/components/ui/text'
import { sampleHistory, sampleReply, topicScore } from '@/lib/learn-data'
import type { Topic } from '@/lib/learn-data'

const HOME_EMPTY_MESSAGE = 'Pick a topic on the map, or ask to add one — e.g. “I want to learn Rust”.'

export function TopicChat({
  topic,
  topics,
  orchestrator,
  offline,
  onBack,
  onCreate,
}: {
  topic: Topic | undefined
  topics: Topic[]
  orchestrator: ModelChoice
  offline: boolean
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
        <PanelHeader
          title={topic.title}
          as="h1"
          onBack={onBack}
          backLabel="Back to home"
          trailing={
            <div className="flex shrink-0 items-center gap-2 py-1 max-md:py-2">
              {topic.due && (
                <span className="inline-flex items-center gap-1 text-xs text-warning">
                  <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                  Review due
                </span>
              )}
              <Text size="xs" tone="muted" className="tabular-nums">
                {topicScore(topic, topics)}/100
              </Text>
            </div>
          }
        />
      )}
      <Conversation
        entries={entries}
        offline={offline}
        onError={setError}
        localFiles={files}
        emptyMessage={topic ? null : HOME_EMPTY_MESSAGE}
      >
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
        offline={offline}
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
        Prior probability: <span className="tabular-nums">{prior}%</span>
        <input
          className="mt-2 block w-full cursor-pointer accent-primary"
          type="range"
          min="1"
          max="50"
          value={prior}
          onChange={event => setPrior(Number(event.target.value))}
          aria-label="Prior probability"
        />
      </label>
      <p>
        Expected positives: <span className="tabular-nums">{positiveWith.toFixed(1)}</span> with the condition and{' '}
        <span className="tabular-nums">{positiveWithout.toFixed(1)}</span> without it per 100 people.
      </p>
      <div className="h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full bg-primary" style={{ width: `${posterior}%` }} />
      </div>
      <p>
        Probability of the condition after a positive test: <strong className="tabular-nums">{Number(posterior.toFixed(1))}%</strong>.
      </p>
    </section>
  )
}
