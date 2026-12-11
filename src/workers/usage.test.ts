import { expect, it } from 'vitest'

import { UsageStore } from '../usage/store.js'
import { brief, temporaryHome } from '../testing/harness.js'
import { sessionName } from './service.js'
import { setup } from './service-fixture.js'

it('records the usage an engine reports for a worker turn and leaves the rest null', async () => {
  const { adapter, workers, database } = await setup({ recordUsage: true })
  const folder = await temporaryHome()
  const worker = await workers.start({ folder, engine: 'agy', ...brief('Do it'), model: 'gem', effort: 'high' })
  await adapter.turnStarted(sessionName(worker.id))
  adapter.answer(sessionName(worker.id), {
    output: 'Done',
    nativeSessionId: 'native-1',
    usage: { calls: null, input: 1000, cacheRead: 9000, cacheWrite: null, output: 200 },
    context: { used: 10_200, limit: 1_000_000 },
  })
  await workers.settled(worker.id)

  expect(new UsageStore(database()).forWorker(worker.id).get(1)).toEqual({
    calls: null,
    input: 1000,
    cacheRead: 9000,
    cacheWrite: null,
    output: 200,
    contextUsed: 10_200,
    contextSize: 1_000_000,
  })
  const row = database().prepare(`SELECT role, engine, model, effort, started_at <= ended_at AS ordered FROM turn_usage`).get()
  expect(row).toEqual({ role: 'worker', engine: 'agy', model: 'gem', effort: 'high', ordered: 1 })
})

it('keeps a worker turn working and adds a warning when no session log can be read', async () => {
  const { adapter, workers } = await setup({ recordUsage: true })
  const worker = await workers.start({ folder: await temporaryHome(), engine: 'codex', ...brief('Do it') })
  await adapter.turnStarted(sessionName(worker.id))
  adapter.answer(sessionName(worker.id), { output: 'Done', nativeSessionId: 'missing' })
  await workers.settled(worker.id)

  const turn = workers.detail(worker.id).turns[0]
  expect(turn?.status).toBe('completed')
  expect(turn?.diagnostics?.warnings).toEqual(['token usage unavailable: no Codex session log was found for this session'])
})
