import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { loadOrCreateToken } from '../../../shared/files.js'
import { freePort } from '../../../shared/ports.js'
import { silentLog, temporaryHome } from '../../../testing/harness.js'
import { ClawClient } from './client.js'
import { ClawProcess } from './process.js'
import { clawPaths, startClawRuntime } from './runtime.js'

const FAKE_CLAW_CLI = fileURLToPath(new URL('./fake-clawo.mjs', import.meta.url))

describe('startClawRuntime', () => {
  it('starts Claw with a token kept in the data home and stops it cleanly', async () => {
    const home = await temporaryHome()
    const port = await freePort()
    const runtime = await startClawRuntime({ home, port, cliPath: FAKE_CLAW_CLI, log: silentLog })
    onTestFinished(() => runtime.stop())
    const token = await readFile(clawPaths(home).token, 'utf8')
    expect(runtime.version).toBe('7.23.4')
    expect(await new ClawClient(`http://127.0.0.1:${port}`, token).health()).toMatchObject({ version: '7.23.4' })
    await runtime.stop()
    expect(await new ClawClient(`http://127.0.0.1:${port}`, '').health(500)).toBeNull()
  })

  it('starts Claw with claude.ai connectors turned off', async () => {
    const port = await freePort()
    const runtime = await startClawRuntime({ home: await temporaryHome(), port, cliPath: FAKE_CLAW_CLI, log: silentLog })
    onTestFinished(() => runtime.stop())
    const health = (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { claudeaiMcp?: string }
    expect(health.claudeaiMcp).toBe('false')
  })

  it('reconciles a surviving Claw before starting a replacement on its port', async () => {
    const home = await temporaryHome()
    const paths = clawPaths(home)
    const port = await freePort()
    const token = await loadOrCreateToken(paths.token)
    const client = new ClawClient(`http://127.0.0.1:${port}`, token)
    const orphan = new ClawProcess({ client, port, cliPath: FAKE_CLAW_CLI, logFile: paths.log, restartDelaysMs: [60_000] })
    await orphan.start()
    onTestFinished(() => orphan.stop())
    const owned = vi.spyOn(ClawClient.prototype, 'verifyRecoveryToken').mockResolvedValue(true)
    let reconciled = 0
    try {
      const runtime = await startClawRuntime({
        home,
        port,
        cliPath: FAKE_CLAW_CLI,
        log: silentLog,
        onReconcile: async () => {
          reconciled++
        },
      })
      onTestFinished(() => runtime.stop())
      expect(owned).toHaveBeenCalledOnce()
      expect(reconciled).toBe(1)
      await expect.poll(() => orphan.running).toBe(false)
      await runtime.stop()
      expect(await client.health(500)).toBeNull()
    } finally {
      owned.mockRestore()
    }
  })

  it('refuses an unsupported Claw version and leaves it stopped', async () => {
    process.env.FAKE_CLAW_VERSION = '8.0.0'
    const port = await freePort()
    try {
      await expect(startClawRuntime({ home: await temporaryHome(), port, cliPath: FAKE_CLAW_CLI, log: silentLog })).rejects.toThrow(
        'Claw 8.0.0 is not supported',
      )
    } finally {
      delete process.env.FAKE_CLAW_VERSION
    }
    expect(await new ClawClient(`http://127.0.0.1:${port}`, '').health(500)).toBeNull()
  })
})
