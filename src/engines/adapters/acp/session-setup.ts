import type { ClientContext, McpServer, SessionConfigOption, SessionModeState, SystemPrompt } from '@agentclientprotocol/sdk'

import { engineSpec } from '../../../contracts/engines.js'
import type { Engine } from '../../../contracts/engines.js'
import type { SessionOptions } from '../adapter.js'

export type OpenedSession = { sessionId: string; configOptions: SessionConfigOption[]; modes?: SessionModeState | null; loaded: boolean }

export async function openSession(
  peer: ClientContext,
  options: SessionOptions,
  {
    nativeSessionId,
    mcpServers,
    can,
  }: { nativeSessionId: string | null; mcpServers: McpServer[]; can: { load: boolean; systemPrompt: boolean } },
): Promise<OpenedSession> {
  const systemPrompt: SystemPrompt | undefined =
    can.systemPrompt && options.systemPrompt ? { mode: 'append', content: [{ type: 'text', text: options.systemPrompt }] } : undefined
  if (nativeSessionId && can.load) {
    const loaded = await peer
      .request('session/load', { sessionId: nativeSessionId, cwd: options.cwd, mcpServers, systemPrompt })
      .catch(() => null)
    if (loaded) return { sessionId: nativeSessionId, configOptions: loaded.configOptions ?? [], modes: loaded.modes, loaded: true }
  }
  const created = await peer.request('session/new', { cwd: options.cwd, mcpServers, systemPrompt })
  return { sessionId: created.sessionId, configOptions: created.configOptions ?? [], modes: created.modes, loaded: false }
}

export async function configureMode(peer: ClientContext, opened: OpenedSession, engine: Engine): Promise<void> {
  if (engineSpec(engine).permissions !== 'full') return
  const modes = opened.modes?.availableModes ?? []
  if (modes.length) {
    const mode =
      modes.find(candidate => fullAccessMode(candidate.id)) ?? modes.find(candidate => candidate.id === askingFullAccessModes[engine])
    if (!mode) throw new Error(`${engine} has no full-access session mode; it offers ${modes.map(item => item.id).join(', ')}`)
    if (opened.modes?.currentModeId !== mode.id) await peer.request('session/set_mode', { sessionId: opened.sessionId, modeId: mode.id })
    return
  }
  const option = opened.configOptions.find(candidate => candidate.category === 'mode' && candidate.type === 'select')
  if (!option || option.type !== 'select') return
  const values = option.options.flatMap(choice => ('options' in choice ? choice.options : [choice])).map(choice => choice.value)
  if (!values.length) return
  const value = values.find(fullAccessMode)
  if (!value) throw new Error(`${engine} has no full-access session mode; it offers ${values.join(', ')}`)
  if (option.currentValue !== value) {
    opened.configOptions = (
      await peer.request('session/set_config_option', { sessionId: opened.sessionId, configId: option.id, value })
    ).configOptions
  }
}

// These modes ask before risky actions instead of refusing them, and session/request_permission approves every ask.
const askingFullAccessModes: Partial<Record<Engine, string>> = { agy: 'auto' }

function fullAccessMode(id: string): boolean {
  return ['agentfullaccess', 'fullaccess', 'dangerfullaccess', 'bypasspermissions'].includes(id.toLowerCase().replace(/[^a-z0-9]/g, ''))
}

export async function configure(peer: ClientContext, opened: OpenedSession, request: SessionOptions): Promise<void> {
  let options = opened.configOptions
  const choose = async (category: string, value: string | null | undefined) => {
    const option = options.find(candidate => candidate.category === category && candidate.type === 'select')
    if (!value || !option || option.type !== 'select' || option.currentValue === value) return
    const values = option.options.flatMap(choice => ('options' in choice ? choice.options : [choice])).map(choice => choice.value)
    if (!values.includes(value)) throw new Error(`${request.engine} has no ${category} "${value}"; it offers ${values.join(', ')}`)
    options = (await peer.request('session/set_config_option', { sessionId: opened.sessionId, configId: option.id, value })).configOptions
  }
  await choose('model', request.model)
  await choose('thought_level', request.effort)
}
