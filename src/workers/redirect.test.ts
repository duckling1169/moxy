import { describe, expect, it } from 'vitest'

import { brief, temporaryRepo } from '../testing/harness.js'
import { REDIRECT_ERROR } from './redirect.js'
import { sessionName } from './service.js'
import { setup } from './service-fixture.js'

const FAST = { stepWaitMs: 200, settleMs: 1000 }

async function running(options: Parameters<typeof setup>[0] = {}) {
  const fixture = await setup({ redirect: FAST, ...options })
  const worker = await fixture.workers.start({ folder: await temporaryRepo(), engine: 'codex', ...brief('Write ten files') })
  const key = sessionName(worker.id)
  await fixture.adapter.turnStarted(key)
  return { ...fixture, worker, key }
}

describe('Workers redirect', () => {
  it('stops the running turn, records who ended it and runs the message in the same session', async () => {
    const { adapter, workers, worker, key } = await running()
    const redirected = await workers.redirect(worker.id, 'Stop, write DONE.txt')
    expect(redirected).toMatchObject({ status: 'in_progress', turnCount: 2, nativeSessionId: `native-${key}` })
    await adapter.turnStarted(key)

    expect(adapter.records[0]).toMatchObject({ interrupts: 1, closed: true })
    expect(adapter.records[1]?.resumeSessionId).toBe(`native-${key}`)
    expect(adapter.records[1]?.prompts[0]).toContain('Stop, write DONE.txt')
    adapter.answer(key, { output: 'Wrote DONE.txt', nativeSessionId: `native-${key}` })
    await workers.settled(worker.id)

    const { turns, worker: after } = workers.detail(worker.id)
    expect(turns[0]).toMatchObject({ status: 'cancelled', error: REDIRECT_ERROR, output: 'partial' })
    expect(turns[0]?.diagnostics?.endedBy).toBe('redirect')
    expect(turns[1]).toMatchObject({ status: 'completed', input: expect.stringContaining('DONE.txt') as unknown })
    expect(turns[1]?.diagnostics?.endedBy).toBe('engine')
    expect(after.nativeSessionId).toBe(`native-${key}`)
  })

  it('behaves like a normal message while the worker is idle', async () => {
    const { adapter, workers, worker, key } = await running()
    adapter.answer(key, { output: 'Done', nativeSessionId: 'native-1' })
    await workers.settled(worker.id)

    await expect(workers.redirect(worker.id, 'Continue')).resolves.toMatchObject({ status: 'in_progress', turnCount: 2 })
    await adapter.turnStarted(key)
    expect(adapter.records.map(record => record.interrupts)).toEqual([0, 0])
    expect(adapter.records[1]?.resumeSessionId).toBe('native-1')
    expect(workers.detail(worker.id).turns[0]?.diagnostics?.endedBy).toBe('engine')
  })

  it('runs the message as the next turn when the turn ends on its own during the redirect', async () => {
    const { adapter, workers, worker, key } = await running()
    adapter.runningSteps.add(key)
    const redirect = workers.redirect(worker.id, 'Redirect')
    adapter.answer(key, { output: 'Finished first', nativeSessionId: 'native-1' })
    adapter.runningSteps.delete(key)

    await expect(redirect).resolves.toMatchObject({ status: 'in_progress', turnCount: 2 })
    expect(workers.detail(worker.id).turns[0]).toMatchObject({ status: 'completed', output: 'Finished first' })
    expect(workers.detail(worker.id).turns[0]?.diagnostics?.endedBy).toBe('engine')
  })

  it('fails clearly and frees the worker when the engine ignores the cancel', async () => {
    const { adapter, workers, worker, key } = await running({ adapterOptions: { interrupt: 'ignores' } })
    await expect(workers.redirect(worker.id, 'Redirect')).rejects.toThrow('did not stop within 1000 ms')

    expect(workers.get(worker.id).status).toBe('cancelled')
    expect(workers.detail(worker.id).turns[0]).toMatchObject({
      status: 'cancelled',
      error: expect.stringContaining('did not stop') as unknown,
    })
    expect(workers.detail(worker.id).turns[0]?.diagnostics?.endedBy).toBe('redirect')
    expect(adapter.records[0]?.cancelled).toBe(true)
    await expect(workers.message(worker.id, 'Try again')).resolves.toMatchObject({ status: 'in_progress', turnCount: 2 })
    await adapter.turnStarted(key)
    await expect(workers.redirect(worker.id, 'And again')).rejects.toThrow('did not stop')
  })

  it('leaves the turn running when the current tool step does not finish in time', async () => {
    const { adapter, workers, worker, key } = await running()
    adapter.runningSteps.add(key)
    await expect(workers.redirect(worker.id, 'Redirect')).rejects.toThrow('still inside a tool step')
    expect(workers.get(worker.id).status).toBe('in_progress')

    adapter.runningSteps.delete(key)
    adapter.answer(key, { output: 'Done', nativeSessionId: 'native-1' })
    await workers.settled(worker.id)
    expect(workers.detail(worker.id).turns[0]).toMatchObject({ status: 'completed' })
    expect(workers.detail(worker.id).turns[0]?.diagnostics?.endedBy).toBe('engine')
  })

  it('names the engine when it cannot stop at a tool step', async () => {
    const { workers, worker } = await running({ adapterOptions: { interrupt: 'unsupported' } })
    await expect(workers.redirect(worker.id, 'Redirect')).rejects.toThrow('Codex cannot be stopped at a tool step')
    expect(workers.get(worker.id).status).toBe('in_progress')
  })

  it('lets a second redirect wait for the first and then replace its turn', async () => {
    const { adapter, workers, worker, key } = await running()
    const first = workers.redirect(worker.id, 'First')
    const second = workers.redirect(worker.id, 'Second')
    await expect(first).resolves.toMatchObject({ turnCount: 2 })
    await expect(second).resolves.toMatchObject({ turnCount: 3, status: 'in_progress' })

    await adapter.turnStarted(key)
    expect(adapter.prompts().map(prompt => prompt.text.includes('Second'))).toEqual([false, false, true])
    expect(workers.detail(worker.id).turns.map(turn => turn.status)).toEqual(['cancelled', 'cancelled', 'in_progress'])
    expect(workers.detail(worker.id).turns.map(turn => turn.diagnostics?.endedBy)).toEqual(['redirect', 'redirect', undefined])
  })

  it('refuses to redirect while the worker is merging', async () => {
    const { adapter, workers, worker, key } = await running()
    adapter.answer(key, { output: 'Done', nativeSessionId: 'native-1' })
    await workers.settled(worker.id)

    await workers.whileIdle(worker.id, async () => {
      await expect(workers.redirect(worker.id, 'Redirect')).rejects.toThrow('merging')
    })
    await expect(workers.redirect(worker.id, 'Redirect')).resolves.toMatchObject({ turnCount: 2 })
  })

  it('records a successful redirect as one session and a lost session as resume_fallback', async () => {
    const kept = await running({ recordUsage: true })
    await kept.workers.redirect(kept.worker.id, 'Redirect')
    await kept.adapter.turnStarted(kept.key)
    kept.adapter.answer(kept.key, { output: 'Done', nativeSessionId: `native-${kept.key}` })
    await kept.workers.settled(kept.worker.id)
    expect(kept.database().prepare('SELECT COUNT(*) AS n FROM rotation_events').get()).toEqual({ n: 0 })

    const lost = await running({ recordUsage: true, adapterOptions: { loadFails: true } })
    await lost.workers.redirect(lost.worker.id, 'Redirect')
    await lost.adapter.turnStarted(lost.key)
    lost.adapter.answer(lost.key, { output: 'Done', nativeSessionId: 'native-new' })
    await lost.workers.settled(lost.worker.id)
    expect(lost.database().prepare('SELECT reason FROM rotation_events').all()).toEqual([{ reason: 'resume_fallback' }])
  })
})
