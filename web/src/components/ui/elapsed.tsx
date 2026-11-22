import { useEffect, useState } from 'react'

import { elapsed } from '@/lib/format'
import { cn } from '@/lib/utils'

export function Elapsed({ from, to = null, className }: { from: string; to?: string | null; className?: string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (to !== null) return
    const timer = setInterval(() => tick(value => value + 1), 1000)
    return () => clearInterval(timer)
  }, [to])
  return <span className={cn('tabular-nums', className)}>{elapsed(from, to)}</span>
}
