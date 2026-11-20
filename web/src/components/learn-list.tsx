import { useState } from 'react'

import { customTrack, samples } from '@/components/learn-preview-data'
import type { PreviewTrack } from '@/components/learn-preview-data'
import { TopicMap } from '@/components/topic-map'
import { initial } from '@/components/topic-map-data'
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
  const [topics, setTopics] = useState(initial)
  const [topic, setTopic] = useState('math')
  const [parent, setParent] = useState('math')
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto text-sm">
      <div className="order-3" hidden={creating}>
        <TopicMap onOpen={onSelect} topics={topics} setTopics={setTopics} selected={topic} onSelect={setTopic} />
      </div>
      <div className="contents">
        <div className="order-1 flex items-center justify-between border-b px-4 py-2">
          <strong>
            Learn <span className="ml-1 text-xs font-normal text-muted-foreground">Preview</span>
          </strong>
          <button
            className={button}
            onClick={() => {
              setParent(topic)
              setCreating(!creating)
            }}
            type="button"
          >
            {creating ? 'Cancel' : '+ New track'}
          </button>
        </div>
        {creating ? (
          <form
            className="order-2 space-y-3 p-4"
            onSubmit={event => {
              event.preventDefault()
              if (goal.trim()) {
                const track = customTrack(goal.trim(), background.trim(), source.trim(), model)
                setTopics(current => [
                  ...current,
                  { id: track.id, title: track.title, description: track.goal, parent, related: [], track: track.id },
                ])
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
              Parent topic
              <select
                value={parent}
                onChange={event => setParent(event.target.value)}
                className="mt-1 w-full rounded-md border bg-background p-2"
              >
                {topics.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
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
          <div className="order-4 border-t p-4">
            <p className="mt-2 text-xs text-warning">Due review</p>
            <button className={`${button} w-full`} onClick={() => onSelect('review')} type="button">
              Bayes’ rule · Recall
            </button>
            <p className="mt-3 text-xs text-muted-foreground">Active tracks</p>
            <div role="group" aria-label="Active learning tracks">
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
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
