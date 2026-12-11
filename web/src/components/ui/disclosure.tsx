import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { SectionTitle } from '@/components/ui/section-title'
import { cn } from '@/lib/utils'

export function Disclosure({ label, children, defaultOpen = false }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <Button variant="ghost" className="-mx-1.5 w-full px-1.5 py-1 max-md:min-h-11" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('size-3.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <SectionTitle as="span">{label}</SectionTitle>
      </Button>
      {open && <div className="pt-1">{children}</div>}
    </div>
  )
}
