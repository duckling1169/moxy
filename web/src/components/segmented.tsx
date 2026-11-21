import type { ReactNode } from 'react'

import { ghost } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function Segmented<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string
  options: readonly T[]
  labels: Record<T, ReactNode>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="inline-flex gap-0.5 rounded-md border p-0.5" role="radiogroup" aria-label={label}>
      {options.map(option => (
        <button
          key={option}
          className={cn(ghost, 'min-h-8 px-2.5 text-xs text-muted-foreground', option === value && 'bg-accent text-primary')}
          type="button"
          role="radio"
          aria-label={option[0]!.toUpperCase() + option.slice(1)}
          title={option[0]!.toUpperCase() + option.slice(1)}
          aria-checked={option === value}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  )
}
