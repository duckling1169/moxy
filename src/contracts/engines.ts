type AdapterKind = 'acp' | 'claw'
type AdapterSpec = { kind: AdapterKind; id: string }
type PermissionMode = 'auto' | 'full'

export type EngineSpec = {
  name: string
  bin: string
  adapter: AdapterSpec
  permissions: PermissionMode
}

export const ENGINE_SPECS = {
  claude: { name: 'Claude', bin: 'claude', adapter: { kind: 'claw', id: 'claude' }, permissions: 'auto' },
  codex: { name: 'Codex', bin: 'codex', adapter: { kind: 'acp', id: 'codex' }, permissions: 'full' },
  agy: { name: 'Antigravity', bin: 'agy', adapter: { kind: 'acp', id: 'agy' }, permissions: 'full' },
} as const satisfies Record<string, EngineSpec>

export type Engine = keyof typeof ENGINE_SPECS
export const ENGINES = Object.keys(ENGINE_SPECS) as Engine[]

export const ORCHESTRATOR_ENGINES = ['claude', 'codex', 'agy'] as const satisfies readonly Engine[]

export type ModelChoice = { engine: Engine; model: string | null; effort: string | null }

export function engineSpec(engine: Engine): EngineSpec {
  return ENGINE_SPECS[engine]
}

export function isEngine(value: string): value is Engine {
  return Object.hasOwn(ENGINE_SPECS, value)
}

export function isOrchestratorEngine(engine: Engine): boolean {
  return (ORCHESTRATOR_ENGINES as readonly Engine[]).includes(engine)
}
