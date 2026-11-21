import type { SharedEngine } from '@contracts/engines'
import { Blend } from 'lucide-react'

import { EngineIcon } from '@/components/engine-icon'
import { cn } from '@/lib/utils'

export function WorkerIcon({ engine, running, small }: { engine: SharedEngine; running?: boolean; small?: boolean }) {
  const size = small ? 'size-3.5' : 'size-4'
  return (
    <span className={cn('relative inline-flex flex-none items-center justify-center', size, running && 'worker-ring')}>
      {engine === 'mixed' ? (
        <Blend role="img" aria-label="Mixed engines" className={cn(size, 'text-muted-foreground')} />
      ) : engine ? (
        <EngineIcon engine={engine} className={size} />
      ) : (
        <span className="size-2 rounded-full border-2 border-faint" />
      )}
    </span>
  )
}
