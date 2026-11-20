import { useState } from 'react'

const main = 'Perron–Frobenius for Markov chains'
const bayes = 'Understanding Bayes’ rule'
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
  tracks: string[]
  onCreate: (track: string) => void
}) {
  const [creating, setCreating] = useState(false)
  const [goal, setGoal] = useState('')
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
              onCreate(goal.trim())
              onSelect(goal.trim())
              setGoal('')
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
            <textarea className="mt-1 w-full rounded-md border bg-background p-2" />
          </label>
          <label className="block">
            Source <span className="text-muted-foreground">(optional)</span>
            <input placeholder="Title or link" className="mt-1 w-full rounded-md border bg-background p-2" />
          </label>
          <label className="block">
            Model
            <select className="mt-1 w-full rounded-md border bg-background p-2">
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
          {[main, bayes, ...tracks].map(track => (
            <button
              aria-current={selected === track || undefined}
              className={`${button} w-full ${selected === track ? 'bg-accent' : ''}`}
              key={track}
              onClick={() => onSelect(track)}
              type="button"
            >
              {track}
            </button>
          ))}
        </>
      )}
    </div>
  )
}

export function LearnPane({ track, focus, onFocus, onBack }: { track: string; focus: boolean; onFocus: () => void; onBack: () => void }) {
  const [concept, setConcept] = useState('')
  const [panel, setPanel] = useState('')
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<{ learner: string; reply: string }[]>([])
  const review = track === 'review'
  const isMain = track === main
  const title = review ? bayes : track
  const goal = isMain
    ? 'Understand when repeated transitions converge to one steady distribution.'
    : review || track === bayes
      ? 'Understand how evidence changes a probability.'
      : track
  function send() {
    if (!draft.trim()) return
    const unsure = /don.t know|no idea|unsure/i.test(draft)
    const reply =
      review || track === bayes
        ? unsure
          ? 'Start with one step: the prior is what you believe before seeing the new evidence. What might change after a positive test?'
          : 'The prior is the starting probability. New evidence updates it; try explaining how a rare condition affects the meaning of a positive test.'
        : unsure
          ? 'Start with one step: the next distribution is a weighted average of the possible transitions. If everyone starts in A, what fraction moves to B?'
          : messages.length === 0
            ? 'Good start. The key is that probability can move in both directions. Now suppose the transition probabilities stay the same: what would a steady distribution need to satisfy?'
            : 'A steady distribution stays unchanged after a transition. Try applying that idea to a different starting distribution. Recall due tomorrow.'
    setMessages([...messages, { learner: draft, reply }])
    setDraft('')
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col border-l max-md:border-0">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <button type="button" className={`${button} md:hidden`} onClick={onBack}>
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
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{goal}</p>
          <div className="mt-5 flex flex-wrap gap-2" aria-label="Concept frontier">
            {['Transitions', 'Steady distribution', 'Convergence'].map((name, index) => (
              <button
                type="button"
                key={name}
                onClick={() => setConcept(concept === name ? '' : name)}
                className={`rounded-md border px-2.5 py-1.5 text-xs ${index === 1 ? 'border-foreground text-foreground' : 'text-muted-foreground'}`}
              >
                {index === 0 ? '✓ ' : index === 1 ? '● ' : '○ '}
                {name}
              </button>
            ))}
          </div>
          {concept && (
            <div className="mt-3 rounded-md border p-3 text-sm">
              <strong>Evidence</strong>
              <p className="mt-1 text-muted-foreground">
                {concept === 'Transitions'
                  ? 'You traced a single transition between the two states.'
                  : 'This concept is ready for more practice; no mastery has been recorded.'}
              </p>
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
              <p className="mt-1 text-muted-foreground">
                {panel === 'Reference'
                  ? 'A transition matrix describes the probability of moving from each state to the next.'
                  : 'A steady distribution does not mean that each individual state stops changing.'}
              </p>
            </div>
          )}
          <div className="space-y-5 py-6 text-[15px] leading-[1.6]">
            {review ? (
              <>
                <p className="text-warning">Fresh recall</p>
                <p>Without looking back, how would you explain the role of prior probability in Bayes’ rule?</p>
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
                <p>If we start entirely in A, will the distribution stay there? What do you expect after many steps, and why?</p>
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
              <p>Think of a familiar example. What do you already know, and what would you like to work out first?</p>
            )}
            {messages.map((message, index) => (
              <div className="space-y-4" key={index}>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Learner</p>
                  <p>{message.learner}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Tutor</p>
                  <p>{message.reply}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <form
        className="border-t p-4"
        onSubmit={event => {
          event.preventDefault()
          send()
        }}
      >
        <div className="mx-auto flex max-w-[72ch] gap-2">
          <textarea
            aria-label="Your response"
            placeholder="Write your response…"
            value={draft}
            onChange={event => setDraft(event.target.value)}
            className="min-h-12 min-w-0 flex-1 resize-y rounded-md border bg-background p-3 text-sm"
          />
          <button
            disabled={!draft.trim()}
            className="self-end rounded-md bg-foreground px-3 py-2 text-sm text-background disabled:opacity-40"
            type="submit"
          >
            Send response
          </button>
        </div>
      </form>
    </div>
  )
}
