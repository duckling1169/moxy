import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { freePort } from '../../../shared/ports.js'
import { temporaryHome } from '../../../testing/harness.js'
import { ClawAdapter } from './adapter.js'
import { ClawClient } from './client.js'
import { ClawProcess } from './process.js'

const FAKE_CLAW_CLI = fileURLToPath(new URL('./fake-clawo.mjs', import.meta.url))
const started: ClawProcess[] = []

afterEach(async () => {
  await Promise.all(started.splice(0).map(claw => claw.stop()))
})

async function adapterOnFakeClaw() {
  const port = await freePort()
  const home = await temporaryHome()
  const client = new ClawClient(`http://127.0.0.1:${port}`, 'a'.repeat(64))
  const claw = new ClawProcess({ client, cliPath: FAKE_CLAW_CLI, port, logFile: join(home, 'claw.log'), healthTimeoutMs: 5000 })
  started.push(claw)
  await claw.start()
  const adapter = new ClawAdapter(client, join(home, 'mcp.json'))
  const session = await adapter.newSession({
    engine: 'claude',
    cwd: home,
    systemPrompt: '',
    sessionKey: 'moxy-w-abc123',
    timeoutMs: 20_000,
  })
  return { session }
}

describe('ClawAdapter interrupt', () => {
  it('waits for the open tool step to finish and then stops the turn as cancelled', async () => {
    const { session } = await adapterOnFakeClaw()
    const turn = session.prompt('slow-step please')
    const startedAt = Date.now()
    await session.interrupt?.({ stepWaitMs: 5000 })

    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(300)
    expect(await turn).toMatchObject({ stopReason: 'cancelled', error: 'stopped' })
  })

  it('does not stop the turn when the tool step outlasts the wait', async () => {
    const { session } = await adapterOnFakeClaw()
    const turn = session.prompt('slow-step please')
    await expect(session.interrupt?.({ stepWaitMs: 100 })).rejects.toThrow('still inside a tool step')

    await session.cancel()
    expect(await turn).toMatchObject({ stopReason: 'cancelled' })
  })

  it('stops a turn that has no tool step open at once', async () => {
    const { session } = await adapterOnFakeClaw()
    const turn = session.prompt('think')
    await session.interrupt?.({ stepWaitMs: 1000 })
    expect(await turn).toMatchObject({ stopReason: 'cancelled', error: 'stopped' })
  })
})
