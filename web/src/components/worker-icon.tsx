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

const OLDER_ENGINE_OPACITY = [0.55, 0.35, 0.2]

export function TaskEngines({ workers, small }: { workers: readonly Worker[]; small?: boolean }) {
  const newestFirst = [...workers].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const [newest = null, ...older] = [...new Set(newestFirst.map(worker => worker.engine))]
  const running = (engine: Engine | null) =>
    workers.some(worker => worker.status === 'in_progress' && (!engine || worker.engine === engine))
  return (
    <span className="relative isolate inline-flex flex-none">
      {older
        .slice(0, OLDER_ENGINE_OPACITY.length)
        .map((engine, index) => (
          <span
            key={engine}
            className="absolute inset-y-0 left-0 inline-flex items-center"
            style={{ transform: `translateX(${(index + 1) * 0.4}rem)`, opacity: OLDER_ENGINE_OPACITY[index], zIndex: -index - 1 }}
          >
            <WorkerIcon engine={engine} running={running(engine)} small={small} />
          </span>
        ))
        .reverse()}
      <WorkerIcon engine={newest} running={running(newest)} small={small} />
    </span>
  )
}
