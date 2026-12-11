import type { Engine } from './contracts/engines.js'
import type { EngineAdapters } from './engines/adapters/adapter.js'
import type { LimitReaders } from './engines/limits/readers.js'
import type { ModelCatalog } from './engines/models.js'
import type { KeepAwake } from './platform/keep-awake.js'
import type { RestartLauncher } from './platform/restart.js'
import type { PushSender } from './platform/push.js'
import type { TailscalePeerLookup } from './platform/tailscale-peer.js'
import type { Log } from './shared/log.js'

export type MoxyOptions = {
  home?: string
  mcpPort?: number
  webPort?: number
  workspace?: string
  adapters?: EngineAdapters
  adapterPort?: number
  adapterCli?: string
  orchestratorTimeoutMs?: number
  tailscaleOwner?: () => Promise<string | null>
  testOrPreviewTailscalePeerLookup?: TailscalePeerLookup
  staticDir?: string
  builtInSkillsRoot?: string
  log?: Log
  limitReaders?: LimitReaders
  models?: Pick<ModelCatalog, 'get'>
  pushSender?: PushSender
  orchestratorAvailable?: (engine: Engine) => boolean
  engineInstalled?: (engine: Engine) => boolean
  restartLauncher?: RestartLauncher
  keepAwake?: Pick<KeepAwake, 'set' | 'release'>
}
