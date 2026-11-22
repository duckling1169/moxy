import { engineSpec, isEngine, isOrchestratorEngine } from '../../contracts/engines.js'
import type { Engine } from '../../contracts/engines.js'
import type { Log } from '../../shared/log.js'
import { canSpawnDirectly, isEngineInstalled } from '../specs.js'
import type { Adapter, EngineAdapters } from './adapter.js'
import { AcpAdapter } from './acp/adapter.js'
import type { AcpAdapterOptions } from './acp/adapter.js'
import { LEARN_SESSION_PREFIX, ORCHESTRATOR_SESSION_PREFIX } from './claw/adapter.js'
import { startClawRuntime } from './claw/runtime.js'

export { LEARN_SESSION_PREFIX, ORCHESTRATOR_SESSION_PREFIX }

export type EngineAdaptersOptions = {
  home: string
  port?: number
  cliPath?: string
  log: Log
  acp?: AcpAdapterOptions
  onReconcile?: (adapters: EngineAdapters) => Promise<void>
}

export function canRunOrchestrator(engine: Engine): boolean {
  if (!isOrchestratorEngine(engine)) return false
  const spec = engineSpec(engine)
  if (spec.adapter.kind === 'claw') return isEngineInstalled(engine)
  return engine === 'codex' || canSpawnDirectly(engine)
}

export function createEngineAdapters(
  adapters: { acp: Adapter; claw: Adapter },
  stop: () => Promise<void> = async () => {},
): EngineAdapters {
  const byKind = { acp: adapters.acp, claw: adapters.claw }
  const all = [adapters.acp, adapters.claw]
  return {
    forEngine: engine => {
      if (!isEngine(engine)) throw new Error(`engine "${String(engine)}" is no longer supported`)
      return byKind[engineSpec(engine).adapter.kind]
    },
    reconcileSessions: async prefix => {
      const results = await Promise.all(all.map(adapter => adapter.reconcileSessions?.(prefix) ?? Promise.resolve([])))
      return results.flat()
    },
    stop,
  }
}

export async function startEngineAdapters(options: EngineAdaptersOptions): Promise<EngineAdapters> {
  const acp = new AcpAdapter(options.acp)
  const runtime = await startClawRuntime({
    home: options.home,
    ...(options.port !== undefined ? { port: options.port } : {}),
    ...(options.cliPath !== undefined ? { cliPath: options.cliPath } : {}),
    log: options.log,
    onReconcile: async claw => {
      await options.onReconcile?.(createEngineAdapters({ acp, claw }))
    },
  })
  return createEngineAdapters({ acp, claw: runtime.adapter }, () => runtime.stop())
}
