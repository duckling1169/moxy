import type { EngineModels, ModelOption } from '../contracts/api.js'
import { ENGINES, engineSpec } from '../contracts/engines.js'
import type { Engine } from '../contracts/engines.js'
import { errorText } from '../shared/errors.js'
import { probeAcpModels } from './adapters/acp/models.js'
import { ACP_COMMANDS, isAcpEngine } from './adapters/acp/process.js'
import type { AcpEngine } from './adapters/acp/process.js'
import { engineUnavailable, isEngineInstalled } from './specs.js'

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const CLAUDE_MODELS: ModelOption[] = [
  { id: 'opus', efforts: CLAUDE_EFFORTS },
  { id: 'sonnet', efforts: CLAUDE_EFFORTS },
  { id: 'haiku', efforts: [] },
].map(({ id, efforts }) => ({ id, label: id.slice(0, 1).toUpperCase() + id.slice(1), efforts, isDefault: false }))

export type ModelCatalogOptions = {
  installed?: (engine: Engine) => boolean
  probe?: (engine: AcpEngine) => Promise<ModelOption[]>
  now?: () => number
  cacheMs?: number
}

export class ModelCatalog {
  private readonly cached = new Map<Engine, { at: number; value: Promise<EngineModels> }>()
  private readonly installed: (engine: Engine) => boolean
  private readonly probe: (engine: AcpEngine) => Promise<ModelOption[]>
  private readonly now: () => number
  private readonly cacheMs: number

  constructor(options: ModelCatalogOptions = {}) {
    this.installed = options.installed ?? isEngineInstalled
    this.probe = options.probe ?? (engine => probeAcpModels(ACP_COMMANDS[engine]()))
    this.now = options.now ?? Date.now
    this.cacheMs = options.cacheMs ?? 30 * 60_000
  }

  get(engine: Engine): Promise<EngineModels> {
    const cached = this.cached.get(engine)
    if (cached && this.now() - cached.at < this.cacheMs) return cached.value
    const value = this.read(engine)
    const entry = { at: this.now(), value }
    this.cached.set(engine, entry)
    void value.then(result => {
      if (result.error && this.cached.get(engine) === entry) this.cached.delete(engine)
    })
    return value
  }

  list(): Promise<EngineModels[]> {
    return Promise.all(ENGINES.filter(engine => this.installed(engine)).map(engine => this.get(engine)))
  }

  private async read(engine: Engine): Promise<EngineModels> {
    try {
      if (!this.installed(engine)) throw new Error(engineUnavailable(engine))
      let models: ModelOption[] = []
      if (isAcpEngine(engine)) models = await this.probe(engine)
      else if (engine === 'claude') models = CLAUDE_MODELS
      return { engine, models, error: null }
    } catch (error) {
      return { engine, models: [], error: errorText(error) }
    }
  }
}

export function checkModelChoice({ engine, models }: EngineModels, model?: string, effort?: string): void {
  if (!models.length) return
  const name = engineSpec(engine).name
  const option = models.find(candidate => candidate.id === model)
  if (!option) throw new Error(`choose a ${name} model: ${models.map(candidate => candidate.id).join(', ')}`)
  if (option.efforts.length && !(effort && option.efforts.includes(effort)))
    throw new Error(`choose an effort for ${name} ${option.id}: ${option.efforts.join(', ')}`)
  if (!option.efforts.length && effort) throw new Error(`${name} ${option.id} has no effort levels; leave effort out`)
}
