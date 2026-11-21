import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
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
      variant="ghost"
      className={cn('p-1.25 text-faint [&_svg]:size-4', on && 'text-muted-foreground', className)}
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
