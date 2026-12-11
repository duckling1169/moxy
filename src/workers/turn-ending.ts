import type { Worker } from '../contracts/api.js'
import type { AdapterSession, TurnResult } from '../engines/adapters/adapter.js'
import { now } from '../shared/clock.js'
import type { UsageRecorder } from '../usage/recorder.js'
import type { TurnEnding, TurnRef } from './store.js'

export type ReplyContext = {
  worker: Worker
  turn: TurnRef
  session: AdapterSession
  startedAt: string
  usage: UsageRecorder | undefined
  reply: TurnResult
}

export async function endingFromReply({ worker, turn, session, startedAt, usage, reply }: ReplyContext): Promise<TurnEnding> {
  const diagnostics = reply.diagnostics ?? {
    stopReason: reply.stopReason === 'end_turn' && reply.error ? null : reply.stopReason,
    toolStepCount: 0,
    toolSteps: [],
    warnings: [],
  }
  const recorded = await usage?.record(
    {
      role: 'worker',
      sessionState: session.loaded ? 'resumed' : 'fresh',
      resumeAttempted: Boolean(worker.nativeSessionId),
      workerId: worker.id,
      turn: turn.number,
      engine: worker.engine,
      model: worker.model,
      effort: worker.effort,
      cwd: worker.cwd,
      startedAt,
      endedAt: now(),
    },
    reply,
  )
  return {
    status: reply.error ? 'failed' : 'completed',
    output: reply.output,
    error: reply.error,
    diagnostics: {
      ...diagnostics,
      warnings: [...diagnostics.warnings, ...sessionChange(worker, reply.nativeSessionId), ...(recorded?.warnings ?? [])],
    },
    nativeSessionId: reply.nativeSessionId,
  }
}

function sessionChange(worker: Worker, replied: string | null): string[] {
  return worker.nativeSessionId && replied && replied !== worker.nativeSessionId
    ? [`The engine answered with session ${replied}, not the stored ${worker.nativeSessionId}`]
    : []
}
