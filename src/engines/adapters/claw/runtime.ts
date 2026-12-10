import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { errorText } from '../../../shared/errors.js'
import { loadOrCreateToken } from '../../../shared/files.js'
import type { Log } from '../../../shared/log.js'
import { ClawAdapter } from './adapter.js'
import { ClawClient } from './client.js'
import { assertSupportedClaw, installedClawCli } from './install.js'
import { pluginsOffSettings } from './plugins.js'
import { ClawProcess } from './process.js'

const DEFAULT_CLAW_PORT = 18796
const CLAW_MAX_SESSIONS = '64'

export type ClawRuntimeOptions = {
  home: string
  port?: number
  cliPath?: string
  log: Log
  onReconcile?: (adapter: ClawAdapter) => Promise<void>
}

export type ClawRuntime = {
  adapter: ClawAdapter
  port: number
  version: string
  stop(): Promise<void>
}

export function clawPaths(home: string) {
  return {
    token: join(home, 'claw-token'),
    log: join(home, 'logs', 'claw.log'),
    mcpConfig: join(home, 'orchestrator-mcp.json'),
    learnMcpConfig: join(home, 'learn-mcp.json'),
  }
}

export async function startClawRuntime(options: ClawRuntimeOptions): Promise<ClawRuntime> {
  const paths = clawPaths(options.home)
  await mkdir(dirname(paths.log), { recursive: true })
  const port = options.port ?? DEFAULT_CLAW_PORT
  const client = new ClawClient(`http://127.0.0.1:${port}`, await loadOrCreateToken(paths.token))
  const adapter = new ClawAdapter(client, paths.mcpConfig, { learnMcpConfigPath: paths.learnMcpConfig, settings: pluginsOffSettings() })
  const claw = new ClawProcess({
    client,
    cliPath: options.cliPath ?? (await installedClawCli()),
    port,
    logFile: paths.log,
    env: { OPENCLAW_SERVE_MAX_SESSIONS: CLAW_MAX_SESSIONS, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  })
  claw.on('crashed', ({ code, restartInMs }) => options.log(`Claw exited with code ${code}; restarting in ${restartInMs / 1000} s`))
  claw.on('restartFailed', error => options.log(`Claw restart failed: ${errorText(error)}`))
  const stop = () =>
    claw
      .stop()
      .catch((error: unknown) => options.log(`Claw stop failed: ${errorText(error)}`))
      .finally(() => client.close())
  try {
    const { version } = await claw.start(async version => {
      assertSupportedClaw(version)
      await options.onReconcile?.(adapter)
    })
    assertSupportedClaw(version)
    options.log(`Claw ${version} on 127.0.0.1:${port}`)
    return { adapter, port, version, stop }
  } catch (error) {
    await stop()
    throw error
  }
}
