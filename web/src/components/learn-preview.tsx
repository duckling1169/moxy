import { useState } from 'react'

import type { LeaderSettings } from '@contracts/api'
import { Composer } from '@/components/composer'
import { LocalMessageAttachment } from '@/components/attachments'
import { customTrack, samples } from '@/components/learn-preview-data'
import type { PreviewTrack } from '@/components/learn-preview-data'
const button =
  'rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring'

export function LearnList({
  selected,
  onSelect,
  tracks,
  onCreate,
}: {
  selected: string | null
  onSelect: (track: string) => void
  tracks: PreviewTrack[]
  onCreate: (track: PreviewTrack) => void
}) {
  const [creating, setCreating] = useState(false)
  const [goal, setGoal] = useState('')
  const [background, setBackground] = useState('')
  const [source, setSource] = useState('')
  const [model, setModel] = useState('Preview model')
  return (
    <div className="border-b p-3 text-sm">
      <div className="mb-3 flex items-center justify-between">
        <strong>
          Learn <span className="ml-1 text-xs font-normal text-muted-foreground">Preview</span>
        </strong>
        <button className={button} onClick={() => setCreating(!creating)} type="button">
          {creating ? 'Cancel' : '+ New track'}
        </button>
      </div>
      {creating ? (
        <form
          className="space-y-3"
          onSubmit={event => {
            event.preventDefault()
            if (goal.trim()) {
              const track = customTrack(goal.trim(), background.trim(), source.trim(), model)
              onCreate(track)
              onSelect(track.id)
              setGoal('')
              setBackground('')
              setSource('')
              setCreating(false)
            }
          }}
        >
          <label className="block">
            Goal
            <textarea
              required
              value={goal}
              onChange={event => setGoal(event.target.value)}
              className="mt-1 w-full rounded-md border bg-background p-2"
            />
          </label>
          <label className="block">
            Background <span className="text-muted-foreground">(optional)</span>
            <textarea
              value={background}
              onChange={event => setBackground(event.target.value)}
              className="mt-1 w-full rounded-md border bg-background p-2"
            />
          </label>
          <label className="block">
            Source <span className="text-muted-foreground">(optional)</span>
            <input
              value={source}
              onChange={event => setSource(event.target.value)}
              placeholder="Title or link"
              className="mt-1 w-full rounded-md border bg-background p-2"
            />
          </label>
          <label className="block">
            Model
            <select
              value={model}
              onChange={event => setModel(event.target.value)}
              className="mt-1 w-full rounded-md border bg-background p-2"
            >
              <option>Preview model</option>
              <option>Preview model · lighter</option>
            </select>
          </label>
          <button className="rounded-md bg-foreground px-3 py-2 text-background" type="submit">
            Create track
          </button>
        </form>
      ) : (
        <>
          <p className="mt-2 text-xs text-warning">Due review</p>
          <button className={`${button} w-full`} onClick={() => onSelect('review')} type="button">
            Bayes’ rule · Recall
          </button>
          <p className="mt-3 text-xs text-muted-foreground">Active tracks</p>
          {[...samples, ...tracks].map(track => (
            <button
              aria-current={selected === track.id || undefined}
              className={`${button} w-full ${selected === track.id ? 'bg-accent' : ''}`}
              key={track.id}
              onClick={() => onSelect(track.id)}
              type="button"
            >
              {track.title}
            </button>
          ))}
        </>
      )}
    </div>
  )
}

export function LearnPane({
  track,
  review,
  focus,
  onFocus,
  onBack,
  leader,
}: {
  track: PreviewTrack
  review: boolean
  focus: boolean
  onFocus: () => void
  onBack: () => void
  leader: LeaderSettings
}) {
  const [concept, setConcept] = useState('')
  const [panel, setPanel] = useState('')
  const [error, setError] = useState('')
  const [messages, setMessages] = useState<{ learner: string; files: File[]; reply: string }[]>([])
  const isMain = track.id === 'markov'
  const showHelp = !review || messages.length > 0
  function send(text: string, files: File[]) {
    const unsure = /don.t know|no idea|unsure/i.test(text)
    const reply = unsure ? track.foothold : track.next
    setMessages(current => [...current, { learner: text, files, reply }])
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <button type="button" className={button} onClick={onBack}>
          Back to tracks
        </button>
        <span className="text-xs text-muted-foreground">Learn · Preview</span>
        <span className="flex-1" />
        <button type="button" className={`${button} max-md:hidden`} onClick={onFocus}>
          {focus ? 'Exit focus' : 'Focus'}
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-[72ch]">
          <h1 className="text-lg font-semibold">{track.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{track.goal}</p>
          <p className={`mt-3 text-xs ${review ? 'text-warning' : 'text-muted-foreground'}`}>
            {review ? 'Fresh recall' : 'Active practice'}
          </p>
          {track.background && (
            <p className="mt-2 text-sm">
              Background: <span className="text-muted-foreground">{track.background}</span>
            </p>
          )}
          {track.source && (
            <p className="mt-1 text-sm">
              Source: <span className="text-muted-foreground">{track.source}</span>
            </p>
          )}
          {track.model && (
            <p className="mt-1 text-sm">
              Model: <span className="text-muted-foreground">{track.model}</span>
            </p>
          )}
          {showHelp && (
            <>
              <div className="mt-5 flex flex-wrap gap-2" aria-label="Concept frontier">
                {track.concepts.map(item => (
                  <button
                    type="button"
                    key={item.name}
                    onClick={() => setConcept(concept === item.name ? '' : item.name)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs ${item.state === 'Current' ? 'border-foreground text-foreground' : 'text-muted-foreground'}`}
                  >
                    {item.name} · {item.state}
                  </button>
                ))}
              </div>
              {concept && (
                <div className="mt-3 rounded-md border p-3 text-sm">
                  <strong>Evidence</strong>
                  <p className="mt-1 text-muted-foreground">{track.concepts.find(item => item.name === concept)?.evidence}</p>
                </div>
              )}
              <div className="mt-3 flex gap-3 border-b pb-4 text-sm">
                <button
                  className="underline underline-offset-4"
                  onClick={() => setPanel(panel === 'Reference' ? '' : 'Reference')}
                  type="button"
                >
                  Reference
                </button>
                <button
                  className="underline underline-offset-4"
                  onClick={() => setPanel(panel === 'Misconceptions' ? '' : 'Misconceptions')}
                  type="button"
                >
                  Misconceptions
                </button>
              </div>
              {panel && (
                <div className="mt-4 text-sm">
                  <strong>{panel}</strong>
                  <p className="mt-1 text-muted-foreground">{panel === 'Reference' ? track.reference : track.misconceptions}</p>
                </div>
              )}
            </>
          )}
          <div className="space-y-5 py-6 text-[15px] leading-[1.6]">
            {showHelp && track.id === 'bayes' && <BayesVisualization />}
            {review ? (
              <>
                <p>{track.reviewQuestion}</p>
              </>
            ) : isMain ? (
              <>
                <p>
                  Imagine a system with two states. Each step, 80% of A stays in A and 20% moves to B. From B, 40% moves to A and 60% stays
                  in B.
                </p>
                <div className="rounded-md border p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <strong>A</strong>
                    <span>A → B: 20%</span>
                    <strong>B</strong>
                    <span>B → A: 40%</span>
                  </div>
                  <p className="mt-2 text-muted-foreground">A → A: 80% &nbsp; · &nbsp; B → B: 60%</p>
                </div>
                <p>{track.question}</p>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Learner</p>
                  <p>Some of it moves to B, but some can move back.</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Tutor</p>
                  <p>Exactly. Both flows matter. What would have to be true of those flows when the distribution stops changing?</p>
                </div>
              </>
            ) : (
              <p>{track.question}</p>
            )}
            {messages.map((message, index) => (
              <div className="space-y-4" key={index}>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Learner</p>
                  <p>{message.learner}</p>
                  {message.files.map((file, fileIndex) => (
                    <LocalMessageAttachment key={fileIndex} file={file} />
                  ))}
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Sample feedback</p>
                  <p>{message.reply}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {error && (
        <p role="alert" className="px-4 text-xs text-destructive">
          {error}
        </p>
      )}
      <Composer leader={leader} running={false} offline={false} onError={setError} preview={{ onSend: send }} />
    </div>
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
