import { ChevronDown, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

import type { OrchestratorTurn } from '@contracts/api'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useStoredFlag } from '@/hooks/use-stored-state'
import { clockTime } from '@/lib/format'
import { cn } from '@/lib/utils'

function preview(output: string) {
  for (const raw of output.split('\n')) {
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

export function FoldableReply({
  turn,
  output,
  children,
  grouped,
}: {
  grouped: boolean
  turn: OrchestratorTurn
  output: string
  children: ReactNode
}) {
  const [collapsed, setCollapsed] = useStoredFlag(
    `turn:${turn.id}:${grouped ? 'group:' : ''}collapsed`,
    !grouped && (turn.collapsed ?? false),
  )
  const at = turn.endedAt ?? turn.startedAt
  return (
    <>
      <Button
        variant="text"
        size="inline"
        aria-expanded={!collapsed}
        className="max-w-full self-start rounded-full py-1 max-md:min-h-9"
        onClick={() => setCollapsed(!collapsed)}
      >
        <ChevronRight
          aria-hidden="true"
          className={cn('size-3.5 shrink-0 transition-transform motion-reduce:transition-none', !collapsed && 'rotate-90')}
        />
        <Text className="truncate" size="xs" tone="muted">
          {collapsed ? turn.summary?.trim() || preview(output) : 'Collapse message'}
        </Text>
        {collapsed && (
          <Text as="time" dateTime={at} size="2xs" tone="faint" className="shrink-0">
            {clockTime(at)}
          </Text>
        )}
      </Button>
      {!collapsed && <div className="flex flex-col gap-1 motion-safe:animate-in motion-safe:fade-in">{children}</div>}
    </>
  )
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
