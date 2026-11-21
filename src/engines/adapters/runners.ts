import { engineSpec } from '../../contracts/engines.js'
import type { Engine } from '../../contracts/engines.js'
import { canSpawnDirectly, isEngineInstalled } from '../specs.js'
import { ACP_COMMANDS, isAcpEngine } from './acp/process.js'
import { AcpOrchestrator } from './acp/runner.js'
import type { AcpOrchestratorOptions } from './acp/runner.js'
import type { OrchestratorRunner } from './runner.js'

export type OrchestratorRunners = (engine: Engine) => OrchestratorRunner

export function canRunOrchestrator(engine: Engine): boolean {
  if (engine === 'claude') return isEngineInstalled(engine)
  return engine === 'codex' || (isAcpEngine(engine) && canSpawnDirectly(engine))
}

export function orchestratorRunners(claude: OrchestratorRunner, acpOptions: AcpOrchestratorOptions = {}): OrchestratorRunners {
  const acp = new Map<Engine, OrchestratorRunner>()
  return engine => {
    if (engine === 'claude') return claude
    if (!isAcpEngine(engine)) throw new Error(`${engineSpec(engine).name} cannot orchestrate Moxy`)
    let runner = acp.get(engine)
    if (!runner) {
      runner = new AcpOrchestrator(ACP_COMMANDS[engine](), acpOptions)
      acp.set(engine, runner)
    }
    return runner
  }
}
