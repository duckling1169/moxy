import { Bot } from 'lucide-react'
import { useId } from 'react'

import { ENGINE_SPECS, isEngine } from '@contracts/engines'
import type { Engine } from '@contracts/engines'
import claude from '@/icons/claude-color.svg?raw'
import codex from '@/icons/codex-color.svg?raw'
import gemini from '@/icons/gemini-color.svg?raw'
import { cn } from '@/lib/utils'

const ICONS: Record<Engine, string> = { claude, codex, agy: gemini }

export function engineName(engine: string): string {
  return isEngine(engine) ? ENGINE_SPECS[engine].name : engine
}

export function EngineIcon({ engine, className }: { engine: string; className?: string }) {
  const label = engineName(engine)
  if (!isEngine(engine)) {
    return (
      <span role="img" aria-label={label} className={cn('inline-flex size-4 shrink-0 text-muted-foreground', className)}>
        <Bot className="size-full" aria-hidden="true" />
      </span>
    )
  }
  return <Icon svg={ICONS[engine]} label={label} className={className} />
}

function Icon({ svg, label, className }: { svg: string; label: string; className?: string }) {
  const id = useId().replace(/[^\w-]/g, '')
  return (
    <span
      role="img"
      aria-label={label}
      className={cn('inline-flex size-4 shrink-0 [&_svg]:size-full', className)}
      dangerouslySetInnerHTML={{ __html: svg.replaceAll('_R_0_', id) }}
    />
  )
}
