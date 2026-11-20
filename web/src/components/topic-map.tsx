import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { Topic } from '@/components/topic-map-data'
import { TopicNeighborhood } from '@/components/topic-neighborhood'

const button =
  'rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring'

export function TopicMap({
  onOpen,
  topics,
  setTopics,
  selected,
  onSelect,
}: {
  onOpen: (id: string) => void
  topics: Topic[]
  setTopics: (topics: Topic[]) => void
  selected: string
  onSelect: (id: string) => void
}) {
  const [mode, setMode] = useState<'map' | 'outline'>('map')
  const [expanded, setExpanded] = useState<string[]>(['math', 'probability', 'linear'])
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  function setSelected(id: string) {
    onSelect(id)
    setLink('')
    setTitle('')
    const parents: string[] = []
    let node = topics.find(item => item.id === id)
    while (node?.parent) {
      parents.push(node.parent)
      node = topics.find(item => item.id === node?.parent)
    }
    setExpanded(current => [...new Set([...current, ...parents])])
  }
  const topic = topics.find(item => item.id === selected)!
  const children = topics.filter(item => item.parent === selected)
  const related = topics.filter(item => topic.related.includes(item.id) || item.related.includes(selected))
  const parent = topics.find(item => item.id === topic.parent)
  const ancestors: Topic[] = []
  let ancestor = parent
  while (ancestor) {
    ancestors.unshift(ancestor)
    ancestor = topics.find(item => item.id === ancestor?.parent)
  }
  function outline(parentId: string | null, depth: number): React.ReactNode {
    return topics
      .filter(item => item.parent === parentId)
      .map(item => {
        const hasChildren = topics.some(child => child.parent === item.id)
        const open = expanded.includes(item.id)
        return (
          <div key={item.id}>
            <div className="flex items-center" style={{ paddingLeft: depth * 16 }}>
              {hasChildren ? (
                <button
                  className={button}
                  aria-label={`${open ? 'Collapse' : 'Expand'} ${item.title}`}
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? expanded.filter(id => id !== item.id) : [...expanded, item.id])}
                >
                  {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
                </button>
              ) : (
                <span className="w-7" />
              )}
              <button className={`${button} ${selected === item.id ? 'bg-accent' : ''}`} onClick={() => setSelected(item.id)}>
                {item.title}
              </button>
            </div>
            {open && outline(item.id, depth + 1)}
          </div>
        )
      })
  }
  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Topic explorer</h1>
          <p className="text-sm text-muted-foreground">Browse ideas and their connections.</p>
        </div>
        <div className="flex rounded-md border">
          <button className={`${button} ${mode === 'map' ? 'bg-accent' : ''}`} onClick={() => setMode('map')} aria-pressed={mode === 'map'}>
            Map
          </button>
          <button
            className={`${button} ${mode === 'outline' ? 'bg-accent' : ''}`}
            onClick={() => setMode('outline')}
            aria-pressed={mode === 'outline'}
          >
            Outline
          </button>
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        {mode === 'map' ? (
          <TopicNeighborhood topics={topics} topic={topic} related={related} onSelect={setSelected} />
        ) : (
          <section aria-label="Topic outline" className="min-h-80 rounded-md border bg-card p-3">
            {outline(null, 0)}
          </section>
        )}
        <section aria-label="Topic details" className="min-w-0">
          <nav aria-label="Topic breadcrumbs" className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {ancestors.map(item => (
              <span key={item.id}>
                <button className="underline underline-offset-4" onClick={() => setSelected(item.id)}>
                  {item.title}
                </button>{' '}
                /{' '}
              </span>
            ))}
            <span>{topic.title}</span>
          </nav>
          <h2 className="mt-3 text-lg font-semibold">{topic.title}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{topic.description}</p>
          {topic.track && (
            <button className="mt-4 rounded-md bg-foreground px-3 py-2 text-sm text-background" onClick={() => onOpen(topic.track!)}>
              Open learning conversation
            </button>
          )}
          <h3 className="mt-6 text-sm font-semibold">Subtopics</h3>
          <div className="mt-1 flex flex-wrap gap-1">
            {children.length ? (
              children.map(item => (
                <button key={item.id} className={button} onClick={() => setSelected(item.id)}>
                  {item.title}
                </button>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No subtopics yet.</p>
            )}
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={event => {
              event.preventDefault()
              if (!title.trim()) return
              const id = crypto.randomUUID()
              setTopics([
                ...topics,
                { id, title: title.trim(), description: 'A topic added in this preview.', parent: selected, related: [] },
              ])
              setTitle('')
            }}
          >
            <input
              aria-label="New subtopic"
              className="min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="New subtopic"
            />
            <button className={`${button} border`} type="submit">
              Add
            </button>
          </form>
          <h3 className="mt-6 text-sm font-semibold">Related topics</h3>
          <div className="mt-1 flex flex-wrap gap-1">
            {related.length ? (
              related.map(item => (
                <button key={item.id} className={button} onClick={() => setSelected(item.id)}>
                  {item.title}
                </button>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No related topics yet.</p>
            )}
          </div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={event => {
              event.preventDefault()
              if (!topics.some(item => item.id === link) || link === selected || related.some(item => item.id === link)) return
              setTopics(topics.map(item => (item.id === selected ? { ...item, related: [...item.related, link] } : item)))
              setLink('')
            }}
          >
            <select
              aria-label="Related topic"
              className="min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
              value={link}
              onChange={event => setLink(event.target.value)}
            >
              <option value="">Choose a topic</option>
              {topics
                .filter(item => item.id !== selected && !related.some(other => other.id === item.id))
                .map(item => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
            </select>
            <button className={`${button} border`} disabled={!link} type="submit">
              Link
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
