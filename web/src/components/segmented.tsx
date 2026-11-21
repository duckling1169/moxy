import type { ReactNode } from 'react'

import { ghost, mutedText } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function Segmented<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
  names,
}: {
  label: string
  options: readonly T[]
  labels: Record<T, ReactNode>
  value: T
  onChange: (value: T) => void
  names?: Partial<Record<T, string>>
}) {
  return (
    <div className="inline-flex gap-0.5 rounded-md border p-0.5" role="radiogroup" aria-label={label}>
      {options.map(option => (
        <button
          key={option}
          className={cn(ghost, mutedText, 'min-h-8 px-2.5', option === value && 'bg-accent text-primary')}
          type="button"
          role="radio"
          aria-label={names?.[option] ?? option[0]!.toUpperCase() + option.slice(1)}
          title={names?.[option] ?? option[0]!.toUpperCase() + option.slice(1)}
          aria-checked={option === value}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  )
}
