import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function Clamped({
  children,
  heightClass = 'max-h-32',
  buttonClass,
}: {
  children: ReactNode
  heightClass?: string
  buttonClass?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || expanded) return
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    return () => observer.disconnect()
  }, [expanded])
  return (
    <div>
      <div ref={ref} className={cn(!expanded && heightClass, !expanded && 'overflow-hidden')}>
        {children}
      </div>
      {(overflowing || expanded) && (
        <Button
          variant="link"
          size="sm"
          className={cn('-mx-2 mt-0.5', buttonClass)}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </Button>
      )}
    </div>
  )
}
