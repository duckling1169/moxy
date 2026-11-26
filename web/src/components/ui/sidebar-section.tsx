import { ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/section-title'
import { Text } from '@/components/ui/text'
import { useStoredFlag } from '@/hooks/use-stored-state'
import { rows } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function SidebarSection({
  storageKey,
  defaultOpen = true,
  label,
  count,
  onOpen,
  collapsedContent,
  children,
}: {
  storageKey: string
  defaultOpen?: boolean
  label: string
  count: number
  onOpen?: () => void
  collapsedContent?: (expand: () => void) => ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useStoredFlag(storageKey, defaultOpen)
  useEffect(() => {
    if (open) onOpen?.()
  }, [open, onOpen])
  let body: ReactNode = null
  if (open) {
    body =
      count > 0 ? (
        <div className={rows}>{children}</div>
      ) : (
        <Text as="div" size="xs" tone="faint" className="px-2 py-1">
          None
        </Text>
      )
  } else if (collapsedContent) {
    body = collapsedContent(() => setOpen(true))
  }
  return (
    <div>
      <Button variant="ghost" className="w-full px-1.5 py-1 max-md:min-h-11" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <SectionTitle as="span">{label}</SectionTitle>
        <Text size="2xs" tone="faint" weight="medium" className="ml-auto tabular-nums">
          {count}
        </Text>
      </Button>
      {body}
    </div>
  )
}
