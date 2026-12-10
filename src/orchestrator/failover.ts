import type { Recovery } from '../contracts/api.js'
import { engineSpec } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { isLimitFailure } from '../engines/recovery.js'

const REPLY_REASON_LIMIT = 300

export function failoverNote(recovery: Recovery, to: Engine): string {
  const from = engineSpec(recovery.engine).name
  const resets = recovery.resetsAt
    ? ` (${from} limit resets ${new Date(recovery.resetsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })})`
    : ''
  return `Switched from ${from} to ${engineSpec(to).name}${resets}`
}

export function interruptedHandoff(from: Engine): string {
  return `[moxy] ${engineSpec(from).name} hit its usage limit partway through the previous attempt at this turn, so it may already have called tools or started workers. Check the existing tasks and workers before you repeat any action.`
}

export function limitText(error: string, output: string | null): string {
  const evidence = [error, output].find(isLimitFailure)
  return (evidence ?? error).slice(0, REPLY_REASON_LIMIT)
}
