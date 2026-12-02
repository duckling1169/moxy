import { Popover } from 'radix-ui'
import { useId, useState } from 'react'

import type { Limit } from '@contracts/api'
import { observation, quotaTone, remainingText } from '@/components/limits-format'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

export function LimitReading({ limit, offline, extra }: { limit?: Limit; offline: boolean; extra?: boolean }) {
  const id = useId()
  const [mode, setMode] = useState<'preview' | 'pinned' | null>(null)
  const preview = () => setMode(current => current ?? 'preview')
  const leave = () => setMode(current => (current === 'preview' ? null : current))
  return (
    <Popover.Root open={mode !== null} onOpenChange={open => setMode(open ? 'pinned' : null)}>
      <Popover.Trigger asChild>
        <Button
          size="inline"
          aria-describedby={mode ? id : undefined}
          onPointerEnter={event => {
            if (event.pointerType === 'mouse') preview()
          }}
          onPointerLeave={leave}
          onFocus={preview}
          onBlur={leave}
          onClick={event => {
            event.preventDefault()
            setMode(mode === 'pinned' ? null : 'pinned')
          }}
        >
          <Text size="2xs" tone={quotaTone(limit, offline)} className="tabular-nums">
            {extra ? `${limit?.name}: ${remainingText(limit)} left` : remainingText(limit)}
          </Text>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          side="top"
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={event => event.preventDefault()}
          onCloseAutoFocus={event => event.preventDefault()}
          className="z-50 max-w-64 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
        >
          <span id={id}>{observation(limit)}</span>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
