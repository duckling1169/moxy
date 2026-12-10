import { describe, expect, it, vi } from 'vitest'

import { NO_LOGON_TASK, Restarter, restartWaitText } from './restart.js'
import type { RestartRecordStore } from './restart-record.js'
import type { RestartWaiting } from './restart.js'

function setup(options: { available?: boolean; launchError?: Error } = {}) {
  const waiting: RestartWaiting = { reply: true, workers: 0 }
  const launch = vi.fn(async () => {
    if (options.launchError) throw options.launchError
  })
  const stop = vi.fn(async () => undefined)
  const log = vi.fn()
  const record = { save: vi.fn<RestartRecordStore['save']>(async () => undefined), clear: vi.fn(async () => undefined) }
  const restarter = new Restarter({
    waiting: () => ({ ...waiting }),
    available: async () => options.available ?? true,
    launch,
    stop,
    record,
    log,
  })
  return { waiting, launch, stop, log, record, restarter }
}

const settle = async () => {
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
}

describe('Restarter', () => {
  it('waits for the reply to end, then restarts once', async () => {
    const { waiting, launch, stop, restarter } = setup()
    expect(await restarter.request()).toEqual({ reply: true, workers: 0 })
    restarter.check()
    await settle()
    expect(launch).not.toHaveBeenCalled()
    waiting.reply = false
    restarter.check()
    restarter.check()
    await settle()
    expect(launch).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('also waits for running workers', async () => {
    const { waiting, launch, restarter } = setup()
    waiting.reply = false
    waiting.workers = 2
    expect(restartWaitText(await restarter.request())).toBe('waiting for 2 workers to finish')
    restarter.check()
    await settle()
    expect(launch).not.toHaveBeenCalled()
    waiting.workers = 0
    restarter.check()
    await settle()
    expect(launch).toHaveBeenCalledTimes(1)
  })

  it('restarts at once when nothing is running', async () => {
    const { waiting, launch, stop, restarter } = setup()
    waiting.reply = false
    expect(restartWaitText(await restarter.request())).toBe('restarting now')
    await settle()
    expect(launch).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('saves the record with the note when a restart is requested', async () => {
    const { record, restarter } = setup()
    await restarter.request('carry on with the audit')
    expect(record.save).toHaveBeenCalledWith('carry on with the audit')
    expect(record.clear).not.toHaveBeenCalled()
  })

  it('does nothing without a request', async () => {
    const { waiting, launch, restarter } = setup()
    waiting.reply = false
    restarter.check()
    await settle()
    expect(launch).not.toHaveBeenCalled()
  })

  it('refuses when there is no logon task', async () => {
    const { launch, stop, record, restarter } = setup({ available: false })
    await expect(restarter.request('x')).rejects.toThrow(NO_LOGON_TASK)
    expect(record.save).not.toHaveBeenCalled()
    restarter.check()
    await settle()
    expect(launch).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
  })

  it('stays up and allows a new request when the helper cannot start', async () => {
    const { waiting, stop, restarter, log, record } = setup({ launchError: new Error('spawn failed') })
    waiting.reply = false
    await expect(restarter.request('x')).rejects.toThrow('spawn failed')
    expect(record.save).toHaveBeenCalledWith('x')
    expect(record.clear).toHaveBeenCalledTimes(1)
    restarter.check()
    await settle()
    expect(stop).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('restarting:'))
  })
})
