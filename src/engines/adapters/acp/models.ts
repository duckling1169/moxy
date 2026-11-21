// Uses the Agent Client Protocol SDK: https://github.com/agentclientprotocol/typescript-sdk

import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'

import type { ModelOption } from '../../../contracts/api.js'
import { withTimeout } from '../../../shared/deadline.js'
import { inTempFolder } from '../../../shared/files.js'
import { startAcpProcess } from './process.js'
import type { AcpCommand, AcpProcessOptions } from './process.js'

export async function probeAcpModels(
  command: AcpCommand,
  options: AcpProcessOptions & { timeoutMs?: number } = {},
): Promise<ModelOption[]> {
  return inTempFolder(async cwd => {
    const process = startAcpProcess(command, cwd, options)
    const app = client({ name: 'moxy-models' }).onRequest('session/request_permission', () => ({ outcome: { outcome: 'cancelled' } }))
    try {
      return await withTimeout(
        Promise.race([
          app.connectWith(process.stream, async agent => {
            await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
            const session = await agent.request('session/new', { cwd, mcpServers: [] })
            const config = selectOption(session.configOptions ?? [], 'model')
            if (!config) return []
            const models: ModelOption[] = []
            for (const model of choices(config)) {
              const configOptions =
                model.value === config.currentValue
                  ? (session.configOptions ?? [])
                  : (
                      await agent.request('session/set_config_option', {
                        sessionId: session.sessionId,
                        configId: config.id,
                        value: model.value,
                      })
                    ).configOptions
              const effort = selectOption(configOptions, 'thought_level')
              models.push({
                id: model.value,
                label: model.name,
                efforts: effort ? choices(effort).map(choice => choice.value) : [],
                isDefault: model.value === config.currentValue,
              })
            }
            return models
          }),
          process.failed('while listing models'),
        ]),
        options.timeoutMs ?? 30_000,
        () => {
          throw new Error('ACP model discovery timed out')
        },
      )
    } finally {
      process.kill()
    }
  })
}

function selectOption(options: SessionConfigOption[], category: string): Extract<SessionConfigOption, { type: 'select' }> | undefined {
  return options.find(
    (option): option is Extract<SessionConfigOption, { type: 'select' }> => option.category === category && option.type === 'select',
  )
}

function choices(option: SessionConfigOption) {
  return option.type === 'select' ? option.options.flatMap(choice => ('options' in choice ? choice.options : [choice])) : []
}
