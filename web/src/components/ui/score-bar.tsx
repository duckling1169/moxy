import { cn } from '@/lib/utils'

function scoreBarClass(value: number): string {
  if (value >= 100) return 'bg-success'
  if (value > 0) return 'bg-warning'
  return 'bg-muted-foreground'
}

export function ScoreBar({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <span
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className={cn('h-1 w-16 shrink-0 overflow-hidden rounded-full bg-muted', className)}
    >
      <span className={cn('block h-full', scoreBarClass(value))} style={{ width: `${value}%` }} />
    </span>
  )
}
