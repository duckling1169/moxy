import type { Worker } from '@contracts/api'
import type { Engine } from '@contracts/engines'
import { EngineIcon } from '@/components/engine-icon'
import { cn } from '@/lib/utils'

const RING = cn(
  "after:absolute after:-inset-1 after:rounded-full after:border-[1.5px] after:border-transparent after:border-t-muted-foreground after:border-r-muted-foreground after:content-['']",
  'motion-safe:after:animate-spin motion-safe:after:[animation-duration:1.1s]',
  'motion-reduce:after:border-border motion-reduce:after:border-t-muted-foreground',
  'in-data-offline:after:animate-none! in-data-offline:after:border-border!',
)

export function WorkerIcon({ engine, running, small }: { engine: Engine | null; running?: boolean; small?: boolean }) {
  const size = small ? 'size-3.5' : 'size-4'
  return (
    <span className={cn('relative inline-flex flex-none items-center justify-center', size, running && RING)}>
      {engine ? <EngineIcon engine={engine} className={size} /> : <span className="size-2 rounded-full border-[1.5px] border-faint" />}
    </span>
  )
}

export function TaskEngines({ workers, small }: { workers: readonly Worker[]; small?: boolean }) {
  const byStart = [...workers].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const engines = [...new Set(byStart.map(worker => worker.engine))]
  const running = (engine?: Engine) => workers.some(worker => worker.status === 'in_progress' && (!engine || worker.engine === engine))
  if (engines.length < 2) return <WorkerIcon engine={engines[0] ?? null} running={running()} small={small} />
  return (
    <span className="inline-flex flex-none items-center -space-x-1">
      {engines.map(engine => (
        <WorkerIcon key={engine} engine={engine} running={running(engine)} small={small} />
      ))}
    </span>
  )
}
