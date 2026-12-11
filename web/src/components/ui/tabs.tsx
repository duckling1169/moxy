import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type TabOption<T extends string> = { id: T; label: ReactNode; name: string }

export function Tabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly TabOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex shrink-0 border-b" role="tablist" aria-label={label}>
      {options.map(option => (
        <Button
          key={option.id}
          variant="ghost"
          className={cn(
            'min-h-10 flex-1 justify-center rounded-none border-b-2 border-transparent text-xs font-medium text-muted-foreground hover:text-foreground max-md:min-h-11',
            option.id === value && 'border-primary text-foreground',
          )}
          role="tab"
          aria-label={option.name}
          aria-selected={option.id === value}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}
