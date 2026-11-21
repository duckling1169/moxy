import { homedir } from 'node:os'
import { join } from 'node:path'

export function moxyHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.MOXY_HOME || join(homedir(), '.moxy')
}

export type MoxyPaths = ReturnType<typeof moxyPaths>

export const moxyPaths = (home = moxyHome()) => ({
  home,
  database: join(home, 'moxy.db'),
  uploads: join(home, 'uploads'),
  config: join(home, 'config.json'),
  limits: join(home, 'limits.json'),
  push: join(home, 'push.json'),
  clawToken: join(home, 'claw-token'),
  mcpToken: join(home, 'mcp-token'),
  webToken: join(home, 'web-token'),
  orchestratorMcpConfig: join(home, 'orchestrator-mcp.json'),
  orchestratorWorkspace: join(home, 'workspace'),
  moxyLog: join(home, 'logs', 'moxy.log'),
  clawLog: join(home, 'logs', 'claw.log'),
})
