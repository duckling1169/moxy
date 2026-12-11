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
  skills: join(home, 'skills'),
  config: join(home, 'config.json'),
  limits: join(home, 'limits.json'),
  push: join(home, 'push.json'),
  restartRequest: join(home, 'restart-request.json'),
  mcpToken: join(home, 'mcp-token'),
  webToken: join(home, 'web-token'),
  orchestratorWorkspace: join(home, 'workspace'),
  learnWorkspace: join(home, 'learn-workspace'),
  moxyLog: join(home, 'logs', 'moxy.log'),
})
