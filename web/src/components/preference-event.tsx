import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import type { MemoryAction, PreferenceEvent as PreferenceEventRow } from '@contracts/api'
import { Markdown } from '@/components/markdown'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const VERB: Record<MemoryAction, string> = { created: 'added', updated: 'updated', deleted: 'removed', restored: 'restored' }

export function PreferenceEvent({ event, onError }: { event: PreferenceEventRow; onError: (message: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-testid="preference-event">
      <Button variant="text" size="inline" className="max-md:min-h-9" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <span>
          Preference {VERB[event.action]} · {event.name}
        </span>
      </Button>
      {open && (
        <div className="border-l border-border pt-1 pl-3.5" data-testid="preference-event-text">
          <Markdown text={event.text} onError={onError} />
        </div>
      )}
    </div>
  )
}
