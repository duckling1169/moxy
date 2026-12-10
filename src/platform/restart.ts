import type { Database } from '../db/database.js'
import { errorText } from '../shared/errors.js'
import type { Log } from '../shared/log.js'
import type { RestartRecordStore } from './restart-record.js'

export type RestartWaiting = { reply: boolean; workers: number }

export type RestartDeps = {
  waiting: () => RestartWaiting
  available: () => Promise<boolean>
  launch: () => Promise<void>
  stop: () => Promise<void>
  record: RestartRecordStore
  log: Log
}

export const NO_LOGON_TASK =
  'Moxy cannot restart itself because it was not started by its logon task. Run moxy install, or restart it yourself.'

export function restartWaitText({ reply, workers }: RestartWaiting): string {
  const parts = [
    ...(reply ? ['the current reply to end'] : []),
    ...(workers ? [`${workers} worker${workers === 1 ? '' : 's'} to finish`] : []),
  ]
  return parts.length ? `waiting for ${parts.join(' and ')}` : 'restarting now'
}

export class Restarter {
  private pending = false
  private firing = false

  constructor(private readonly deps: RestartDeps) {}

  async request(note?: string): Promise<RestartWaiting> {
    if (this.firing) return this.deps.waiting()
    if (!(await this.deps.available())) throw new Error(NO_LOGON_TASK)
    await this.deps.record.save(note)
    this.pending = true
    const waiting = this.deps.waiting()
    if (!waiting.reply && waiting.workers === 0) await this.fire()
    return waiting
  }

  check(): void {
    if (!this.pending || this.firing) return
    const { reply, workers } = this.deps.waiting()
    if (reply || workers > 0) return
    this.fire().catch((error: unknown) => this.deps.log(`restart failed: ${errorText(error)}`))
  }

  private async fire(): Promise<void> {
    this.firing = true
    try {
      await this.deps.launch()
    } catch (error) {
      this.firing = false
      this.pending = false
      await this.deps.record.clear()
      throw error
    }
    this.deps.log('restarting: the helper waits for this process to exit, then starts the logon task')
    setImmediate(() => void this.deps.stop().catch((error: unknown) => this.deps.log(`stop failed: ${errorText(error)}`)))
  }
}

export type RestartLauncher = Pick<RestartDeps, 'available' | 'launch'>

function databaseWaiting(database: Database): () => RestartWaiting {
  const query = database.prepare(
    `SELECT EXISTS (SELECT 1 FROM orchestrator_turns WHERE status = 'in_progress') AS reply, (SELECT COUNT(*) FROM worker_turns WHERE status = 'in_progress') AS workers`,
  )
  return () => {
    const row = query.get()
    return { reply: Number(row?.reply) === 1, workers: Number(row?.workers) }
  }
}

export function createRestarter(
  database: Database,
  options: { launcher: RestartLauncher | undefined; stop: () => Promise<void>; record: RestartRecordStore; log: Log },
): Restarter {
  const { launcher, stop, record, log } = options
  const restarter = new Restarter({
    waiting: databaseWaiting(database),
    available: launcher?.available ?? (() => Promise.resolve(false)),
    launch: launcher?.launch ?? (() => Promise.resolve()),
    stop,
    record,
    log,
  })
  database.onChange(() => restarter.check())
  return restarter
}
