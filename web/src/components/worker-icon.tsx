import type { Worker } from '@contracts/api'
import { EngineIcon } from '@/components/engine-icon'
import { cn } from '@/lib/utils'

export function WorkerIcon({ engine, running, small }: { engine: string | null; running?: boolean; small?: boolean }) {
  const size = small ? 'size-3.5' : 'size-4'
  return (
    <span className={cn('relative inline-flex flex-none items-center justify-center', size, running && 'worker-ring')}>
      {engine ? <EngineIcon engine={engine} className={size} /> : <span className="size-2 rounded-full border-2 border-faint" />}
    </span>
  )
}

const OLDER_ENGINE_OPACITY = [0.55, 0.35, 0.2]

export function TaskEngines({ workers, small }: { workers: readonly Worker[]; small?: boolean }) {
  const newestFirst = [...workers].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const [newest = null, ...older] = [...new Set(newestFirst.map(worker => worker.engine))]
  const visibleOlder = older.slice(0, OLDER_ENGINE_OPACITY.length)
  const running = (engine: string | null) =>
    workers.some(worker => worker.status === 'in_progress' && (!engine || worker.engine === engine))
  return (
    <span
      className="relative isolate inline-flex flex-none"
      style={visibleOlder.length > 0 ? { paddingRight: `${visibleOlder.length * 0.4}rem` } : undefined}
    >
      {visibleOlder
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
