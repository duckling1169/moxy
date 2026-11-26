import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { selectedItem } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function Segmented<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
  names,
  itemClassName,
}: {
  label: string
  options: readonly T[]
  labels: Record<T, ReactNode>
  value: T
  onChange: (value: T) => void
  names?: Partial<Record<T, string>>
  itemClassName?: string
}) {
  return (
    <div className="inline-flex gap-0.5 rounded-md border p-0.5" role="radiogroup" aria-label={label}>
      {options.map(option => {
        const accessibleName = names?.[option] ?? option.slice(0, 1).toUpperCase() + option.slice(1)
        return (
          <Button
            key={option}
            variant="ghost"
            className={cn(
              'min-h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground max-md:min-h-9',
              option === value && selectedItem,
              itemClassName,
            )}
            role="radio"
            aria-label={accessibleName}
            title={accessibleName}
            aria-checked={option === value}
            onClick={() => onChange(option)}
          >
            {labels[option]}
          </Button>
        )
      })}
    </div>
  )
}
