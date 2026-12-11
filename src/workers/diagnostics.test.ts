import { expect, it, vi } from 'vitest'
import { AcpAdapter } from '../engines/adapters/acp/adapter.js'
import { fakeAcpAgent } from '../engines/adapters/acp/fake-agent.js'
import { brief } from '../testing/harness.js'
import { waitUntil } from '../testing/fixtures.js'
import { setup } from './service-fixture.js'
it.each(['completed', 'failed', 'cancelled'] as const)('persists ACP diagnostics for a %s turn', async status => {
  const { workers, home, adapter, restart } = await setup()
  const tail = 'x'.repeat(2048)
  const fake = fakeAcpAgent({
    stderr: 'discard' + tail,
    toolCallFirst: true,
    hang: status === 'cancelled',
    ...(status === 'failed' && {
      meta: { jetbrains: { air: { version: 1, sessionFailure: { severity: 'error', title: 'Bridge failure' } } } },
    }),
  })
  vi.spyOn(adapter, 'forEngine').mockReturnValue(new AcpAdapter({ spawn: fake.spawn }))
  const worker = await workers.start({ folder: home, engine: 'codex', ...brief('Go') })
  if (status === 'cancelled') {
    await waitUntil(() => fake.log.prompts.length === 1)
    await workers.stop(worker.id)
  }
  await workers.settled(worker.id)
  const diagnostics = restart().detail(worker.id).turns[0]
  expect(diagnostics).toMatchObject({
    status,
    diagnostics: {
      stopReason: status === 'cancelled' ? 'cancelled' : 'end_turn',
      toolStepCount: 1,
      toolSteps: [{ title: 'Read the diff', status: 'completed' }],
      warnings: { failed: ['error: Bridge failure', tail], cancelled: [tail], completed: [] }[status],
    },
  })
})
