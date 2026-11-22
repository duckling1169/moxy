import { cn } from '@/lib/utils'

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
      <span className="block h-full bg-primary/70" style={{ width: `${value}%` }} />
    </span>
  )
}
