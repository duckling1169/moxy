import { describe, expect, it } from 'vitest'

import type { Task } from '../contracts/api.js'
import { planStatus } from './transitions.js'

const base: Task = {
  id: 'a',
  title: 'A',
  repoRoot: null,
  plan: '',
  notes: '',
  testing: '',
  status: 'in_progress',
  revision: null,
  howToTry: null,
  statusReason: null,
  replacedBy: null,
  waitingOn: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const exists = (id: string) => id === 'b'
const plan = (patch: Parameters<typeof planStatus>[1], task: Partial<Task> = {}) => planStatus({ ...base, ...task }, patch, exists)

describe('planStatus', () => {
  it('needs a reason for on_hold and dropped', () => {
    expect(() => plan({ status: 'on_hold' })).toThrow('on_hold needs a reason')
    expect(() => plan({ status: 'dropped', reason: '  ' })).toThrow('dropped needs a reason')
    expect(plan({ status: 'on_hold', reason: ' later ' })).toEqual({ status: 'on_hold', statusReason: 'later', replacedBy: null })
  })

  it('keeps the existing reason and replacement when the status does not change', () => {
    const dropped = { status: 'dropped', statusReason: 'old', replacedBy: 'b' } as const
    expect(plan({ status: 'dropped' }, dropped)).toMatchObject({ statusReason: 'old', replacedBy: 'b' })
    expect(plan({ reason: 'new' }, dropped)).toMatchObject({ statusReason: 'new', replacedBy: 'b' })
  })

  it('accepts a replacement only for dropped and only for a real, different task', () => {
    expect(plan({ status: 'dropped', reason: 'merged', replacedBy: 'b' })).toMatchObject({ replacedBy: 'b' })
    expect(() => plan({ status: 'on_hold', reason: 'x', replacedBy: 'b' })).toThrow('replaced_by only applies')
    expect(() => plan({ status: 'dropped', reason: 'x', replacedBy: 'a' })).toThrow('cannot replace itself')
    expect(() => plan({ status: 'dropped', reason: 'x', replacedBy: 'zz' })).toThrow('unknown task zz')
  })

  it('rejects a reason with a status that takes none', () => {
    expect(() => plan({ status: 'completed', reason: 'x' })).toThrow('reason only applies')
    expect(() => plan({ reason: 'x' })).toThrow('reason only applies')
  })

  it('reopening returns only the status, and the store clears the reason', () => {
    expect(plan({ status: 'in_progress' }, { status: 'on_hold', statusReason: 'x' })).toEqual({ status: 'in_progress' })
  })

  it('sets waiting_on only on an active task and turns "" into null', () => {
    expect(plan({ waitingOn: ' ok? ' })).toEqual({ waitingOn: 'ok?' })
    expect(plan({ waitingOn: '' })).toEqual({ waitingOn: null })
    expect(() => plan({ waitingOn: 'ok?' }, { status: 'on_hold', statusReason: 'x' })).toThrow('waiting_on only applies')
    expect(() => plan({ status: 'completed', waitingOn: 'ok?' })).toThrow('waiting_on only applies')
  })
})
