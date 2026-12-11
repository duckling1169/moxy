import type { Turn, Worker } from '../contracts/api.js'
import type { InboxItem } from './store.js'

export type WorkerTurnEnded = {
  warnings?: string[]
  workerId: string
  taskId: string | null
  title: string
  turn: number
  status: string
  output: string | null
  error: string | null
}

export function workerTurnEnded(worker: Worker, turn: Turn, warnings?: string[]): InboxItem {
  return {
    kind: 'worker_turn_ended',
    source: `worker:${worker.id}:${turn.number}`,
    body: {
      workerId: worker.id,
      taskId: worker.taskId,
      title: worker.title,
      turn: turn.number,
      status: turn.status,
      output: turn.output,
      error: turn.error,
      ...(warnings?.length && { warnings }),
    },
  }
}
