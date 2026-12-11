import type { Task, TaskStatus } from '../contracts/api.js'

export type StatusPatch = { status?: TaskStatus; reason?: string; replacedBy?: string; waitingOn?: string }

export type StatusChange = { status?: TaskStatus; statusReason?: string | null; replacedBy?: string | null; waitingOn?: string | null }

function checkFields(next: TaskStatus, fields: { reason?: string; replacedBy?: string; waitingOn?: string }): void {
  if (fields.reason !== undefined && next !== 'on_hold' && next !== 'dropped') throw new Error('reason only applies to on_hold and dropped')
  if (fields.replacedBy && next !== 'dropped') throw new Error('replaced_by only applies to status "dropped"')
  if (fields.waitingOn && next !== 'in_progress') throw new Error('waiting_on only applies to a task that is in_progress')
}

export function planStatus(current: Task, patch: StatusPatch, replacementExists: (id: string) => boolean): StatusChange {
  const next = patch.status ?? current.status
  const reason = patch.reason?.trim()
  const replacedBy = patch.replacedBy?.trim()
  const waitingOn = patch.waitingOn?.trim()
  checkFields(next, { reason, replacedBy, waitingOn })
  const change: StatusChange = {}
  if (waitingOn !== undefined) change.waitingOn = waitingOn || null
  if (patch.status === undefined && reason === undefined && replacedBy === undefined) return change
  if (next === 'in_progress' || next === 'completed') {
    return patch.status === undefined ? change : { ...change, status: next }
  }
  const keptReason = current.status === next ? current.statusReason : null
  const finalReason = reason || keptReason
  if (!finalReason) throw new Error(`${next} needs a reason`)
  if (replacedBy) {
    if (replacedBy === current.id) throw new Error('a task cannot replace itself')
    if (!replacementExists(replacedBy)) throw new Error(`unknown task ${replacedBy}`)
  }
  const keptReplacement = current.status === 'dropped' ? current.replacedBy : null
  return {
    ...change,
    status: next,
    statusReason: finalReason,
    replacedBy: next === 'dropped' ? replacedBy || keptReplacement : null,
  }
}
