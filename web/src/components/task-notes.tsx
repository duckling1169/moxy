import { useState } from 'react'
import type { TaskDetail } from '@contracts/api'
import type { NoteRead } from '@contracts/recall'

import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { Disclosure } from '@/components/ui/disclosure'
import { Text } from '@/components/ui/text'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { stack } from '@/lib/styles'

export function TaskNotes({ taskId, notes, nextOffset }: { taskId: string; notes: TaskDetail['noteRefs']; nextOffset: number | null }) {
  if (!notes.length) return null
  return (
    <Disclosure label="Notes">
      <NoteList key={JSON.stringify([notes, nextOffset])} taskId={taskId} notes={notes} nextOffset={nextOffset} />
    </Disclosure>
  )
}

function NoteList({ taskId, notes, nextOffset }: { taskId: string; notes: TaskDetail['noteRefs']; nextOffset: number | null }) {
  const [items, setItems] = useState(notes)
  const [next, setNext] = useState(nextOffset)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const more = async () => {
    if (next === null || pending) return
    setPending(true)
    setError(null)
    try {
      const page = await api.taskNotes(taskId, next)
      setItems(previous => [...previous, ...page.items])
      setNext(page.nextOffset)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className={stack}>
      {items.map(note => (
        <Disclosure key={`${note.id}:${note.revision}`} label={note.title}>
          <NoteBody taskId={taskId} noteId={note.id} revision={note.revision} />
        </Disclosure>
      ))}
      {error && (
        <Text size="xs" tone="muted">
          {error}
        </Text>
      )}
      {next !== null && (
        <Button variant="link" size="sm" onClick={() => void more()} disabled={pending}>
          {pending ? 'Loading…' : 'Load more notes'}
        </Button>
      )}
    </div>
  )
}

function NoteBody({ taskId, noteId, revision }: { taskId: string; noteId: number; revision: number }) {
  const { data, error, reload } = useFetched(signal => api.taskNote(taskId, noteId, { revision, signal }), [taskId, noteId, revision])
  const [pages, setPages] = useState<NoteRead[]>([])
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  if (!data) return <NoteLoading error={error} reload={reload} />
  const last = pages.at(-1) ?? data
  const more = async () => {
    if (last.nextOffset === null || pending) return
    setPending(true)
    setFailure(null)
    try {
      const page = await api.taskNote(taskId, noteId, { revision, offset: last.nextOffset })
      setPages(previous => [...previous, page])
    } catch (cause) {
      setFailure(errorMessage(cause))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className={stack}>
      <Markdown text={[data, ...pages].map(page => page.body).join('')} />
      {failure && (
        <Text size="xs" tone="muted">
          {failure}
        </Text>
      )}
      {last.nextOffset !== null && (
        <Button variant="link" size="sm" onClick={() => void more()} disabled={pending}>
          {pending ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </div>
  )
}

function NoteLoading({ error, reload }: { error: string | null; reload: () => void }) {
  if (!error)
    return (
      <Text size="xs" tone="muted">
        Loading…
      </Text>
    )
  return (
    <div className={stack}>
      <Text size="xs" tone="muted">
        {error}
      </Text>
      <Button variant="link" size="sm" onClick={reload}>
        Retry
      </Button>
    </div>
  )
}
