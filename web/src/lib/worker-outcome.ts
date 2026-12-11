import type { Merge, Worker, WorkerStep } from '@contracts/api'

const REASON_MAX_LENGTH = 90
const SHORT_SHA_LENGTH = 7

export type OutcomeInput = {
  worker: Pick<Worker, 'id' | 'status' | 'repo'>
  turnCount: number
  merges: readonly Merge[]
  step: WorkerStep | null
  failure: string | null
}

function shortReason(text: string): string {
  const line = (text.split(/\r?\n/).find(item => item.trim()) ?? '').trim()
  return line.length > REASON_MAX_LENGTH ? `${line.slice(0, REASON_MAX_LENGTH - 1)}…` : line
}

function moreTurns(turnCount: number): string {
  const extra = turnCount - 1
  return extra > 0 ? ` after ${extra} more ${extra === 1 ? 'turn' : 'turns'}` : ''
}

export function workerOutcome({ worker, turnCount, merges, step, failure }: OutcomeInput): string | null {
  switch (worker.status) {
    case 'in_progress':
      return step ? `Now: ${step.text}` : null
    case 'failed': {
      const reason = failure ? shortReason(failure) : ''
      return reason ? `Failed: ${reason}` : 'Failed'
    }
    case 'cancelled':
      return 'Stopped'
    case 'completed': {
      const merged = merges.filter(merge => merge.workerId === worker.id && merge.status === 'completed' && merge.revision).at(-1)
      if (merged?.revision) return `Merged as ${merged.revision.slice(0, SHORT_SHA_LENGTH)}${moreTurns(turnCount)}`
      return worker.repo ? 'Not merged' : null
    }
  }
}
