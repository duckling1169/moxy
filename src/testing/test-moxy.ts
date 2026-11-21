import { onTestFinished } from 'vitest'

import { startMoxy } from '../app.js'
import type { Moxy, MoxyOptions } from '../app.js'
import type { OrchestratorRunner, OrchestratorTurnRequest } from '../engines/adapters/runner.js'
import { ModelCatalog } from '../engines/models.js'
import { inboxPart } from '../orchestrator/inbox.js'
import { KeepAwake } from '../platform/keep-awake.js'
import { freePort } from '../shared/ports.js'
import { FAKE_CLAW_CLI } from './fixtures.js'
import { silentLog, temporaryHome } from './harness.js'

export const ALLOWED_LOGIN = 'you@example.com'

export type EchoOrchestrator = OrchestratorRunner & { requests: OrchestratorTurnRequest[] }

export function echoOrchestrator(): EchoOrchestrator {
  return {
    requests: [],
    async run(request) {
      this.requests.push(request)
      return { output: `You said: ${inboxPart(request.message)}`, error: null, nativeSessionId: 'native-1' }
    },
    async stop() {},
  }
}

export async function startTestMoxy(options: MoxyOptions = {}): Promise<Moxy> {
  const orchestrator = echoOrchestrator()
  const moxy = await startMoxy({
    home: await temporaryHome(),
    clawPort: await freePort(),
    mcpPort: await freePort(),
    webPort: await freePort(),
    clawCli: FAKE_CLAW_CLI,
    orchestrators: () => orchestrator,
    tailscaleOwner: async () => ALLOWED_LOGIN,
    log: silentLog,
    limitReaders: {
      codex: async () => [],
      agy: async () => [],
      claude: async () => [],
    },
    models: new ModelCatalog({ installed: () => true, probe: async () => [] }),
    orchestratorAvailable: () => true,
    keepAwake: new KeepAwake({ command: null }),
    pushSender: async () => ({ ok: true }),
    ...options,
  })
  onTestFinished(() => moxy.stop())
  return moxy
}

type Call = { method?: string; body?: unknown; headers?: Record<string, string> }

export function webCall(moxy: Moxy, path: string, { method = 'GET', body, headers = {} }: Call = {}): Promise<Response> {
  return fetch(`http://127.0.0.1:${moxy.webPort}${path}`, {
    method,
    headers: {
      'Tailscale-User-Login': ALLOWED_LOGIN,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

export async function webJson<T>(response: Promise<Response>): Promise<T> {
  return (await (await response).json()) as T
}
