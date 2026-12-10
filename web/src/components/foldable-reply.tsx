import { cleanProgress } from '@contracts/progress'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

import { splitDetails } from '@contracts/details'
import type { OrchestratorTurn } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useStoredFlag } from '@/hooks/use-stored-state'
import { clockTime } from '@/lib/format'

function preview(output: string) {
  for (const raw of splitDetails(cleanProgress(output)).main.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) continue
    const plain = line
      .replace(/^([#>+-]+|\d+\.)\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\*|\x60|__|~~/g, '')
      .trim()
    if (!plain) continue
    const sentence = plain.split(/(?<=[.!?])\s/, 1)[0] ?? plain
    if (sentence.length <= 100) return sentence
    return (sentence.slice(0, 99).replace(/\s+\S*$/, '') || sentence.slice(0, 99)) + '…'
  }
  return 'Message'
}

export function EarlierUpdates({ turns, children }: { turns: OrchestratorTurn[]; children: ReactNode }) {
  const last = turns.at(-1)
  const [open, setOpen] = useStoredFlag(`updates:${last?.id}:open`, false)
  if (!last) return null
  const at = last.endedAt ?? last.startedAt
  const label = `${turns.length} earlier update${turns.length === 1 ? '' : 's'}`
  const Icon = open ? ChevronDown : ChevronRight
  return (
    <>
      <Button
        variant="text"
        size="inline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-w-0 max-w-full self-start py-1 max-md:min-h-9"
      >
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        <Text size="xs" tone="muted" className="shrink-0">
          {open ? `Hide ${label}` : label}
        </Text>
        {!open && (
          <>
            <Text size="xs" tone="faint">
              ·
            </Text>
            <Text size="xs" tone="muted" className="truncate">
              {last.summary?.trim() || preview(last.output ?? '')}
            </Text>
            <Text as="time" dateTime={at} size="2xs" tone="faint" className="shrink-0 whitespace-nowrap">
              {clockTime(at)}
            </Text>
          </>
        )}
      </Button>
      {open && children}
    </>
  )
}
