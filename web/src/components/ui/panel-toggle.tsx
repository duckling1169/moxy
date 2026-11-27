import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { selectedItem } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function PanelToggle({
  label,
  on,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string
  on?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <Button
      variant="icon"
      size="icon"
      className={cn('size-7 shrink-0 justify-center p-0 max-md:size-9 [&_svg]:size-4', on && selectedItem, className)}
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
