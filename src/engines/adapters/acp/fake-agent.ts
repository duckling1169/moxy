import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough, Readable, Writable } from 'node:stream'

import { agent, ndJsonStream } from '@agentclientprotocol/sdk'
import type {
  ClientContext,
  McpServer,
  RequestPermissionOutcome,
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
} from '@agentclientprotocol/sdk'

import type { SpawnPiped } from '../../../shared/exec.js'

export type FakeAcpOptions = {
  http?: boolean
  loadSession?: boolean
  failLoadSession?: boolean
  systemPrompt?: boolean
  configOptions?: SessionConfigOption[]
  modes?: SessionModeState
  configOptionsByModel?: Record<string, SessionConfigOption[]>
  permissionOnOpen?: boolean
  hangOnOpen?: boolean
  failPrompt?: boolean
  stderr?: string
  reply?: string
  chunks?: { text: string; messageId?: string; phase?: unknown; tool?: boolean }[]
  askPermission?: boolean
  hang?: boolean
  ignoreCancel?: boolean
  runningTool?: { finishAfterMs?: number }
  toolCallFirst?: boolean
  usageUpdates?: { used: number; size: number; sessionId?: string }[]
  meta?: Record<string, unknown>
  usage?: Record<string, unknown>
  stopReason?: 'end_turn' | 'cancelled'
}

export type FakeAcpLog = {
  initializes: unknown[]
  spawned: { command: string; args: readonly string[]; cwd?: string }[]
  newSessions: { cwd: string; mcpServers: McpServer[]; systemPrompt?: string }[]
  loads: { sessionId: string; mcpServers: McpServer[]; systemPrompt?: string }[]
  prompts: { sessionId: string; text: string }[]
  configs: { configId: string; value: unknown }[]
  modes: { sessionId: string; modeId: string }[]
  permission: RequestPermissionOutcome | null
  cancelled: number
  killed: number
}

export function fakeAcpAgent(options: FakeAcpOptions = {}): { spawn: SpawnPiped; log: FakeAcpLog } {
  const log: FakeAcpLog = {
    initializes: [],
    spawned: [],
    newSessions: [],
    loads: [],
    prompts: [],
    configs: [],
    modes: [],
    permission: null,
    cancelled: 0,
    killed: 0,
  }
  let sessions = 0

  const spawn: SpawnPiped = (command, args, spawnOptions = {}) => {
    log.spawned.push({ command, args, ...(spawnOptions.cwd ? { cwd: spawnOptions.cwd } : {}) })
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const child = Object.assign(new EventEmitter(), {
      stdin,
      stdout,
      stderr,
      pid: undefined,
      exitCode: null as number | null,
      kill: () => {
        if (child.exitCode !== null) return true
        log.killed++
        child.exitCode = 0
        stdout.end()
        setImmediate(() => child.emit('close', 0))
        return true
      },
    })

    const cancels = new Set<() => void>()
    const app = agent({ name: 'fake-acp' })
      .onRequest('initialize', ({ params }) => {
        log.initializes.push(params.clientCapabilities)
        return {
          protocolVersion: params.protocolVersion,
          agentCapabilities: {
            loadSession: options.loadSession ?? false,
            mcpCapabilities: { http: options.http ?? false },
            ...(options.systemPrompt ? { sessionCapabilities: { systemPrompt: {} } } : {}),
          },
        }
      })
      .onRequest('session/new', async ({ params, client }) => {
        log.newSessions.push({ cwd: params.cwd, mcpServers: params.mcpServers, ...promptOf(params.systemPrompt) })
        if (options.permissionOnOpen) {
          const answer = await client.request('session/request_permission', {
            sessionId: 'fake-opening',
            toolCall: { toolCallId: 'read-1', title: 'Read a file' },
            options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
          })
          log.permission = answer.outcome
        }
        if (options.hangOnOpen) await new Promise<void>(resolve => cancels.add(resolve))
        return { sessionId: `fake-${++sessions}`, configOptions: options.configOptions ?? [], modes: options.modes }
      })
      .onRequest('session/load', async ({ params, client }) => {
        log.loads.push({ sessionId: params.sessionId, mcpServers: params.mcpServers, ...promptOf(params.systemPrompt) })
        if (options.failLoadSession) throw new Error('Session not found')
        await client.notify('session/update', {
          sessionId: params.sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Earlier reply. ' } },
        })
        return { configOptions: options.configOptions ?? [], modes: options.modes }
      })
      .onRequest('session/set_mode', ({ params }) => {
        log.modes.push({ sessionId: params.sessionId, modeId: params.modeId })
        return {}
      })
      .onRequest('session/set_config_option', ({ params }) => {
        log.configs.push({ configId: params.configId, value: params.value })
        return { configOptions: options.configOptionsByModel?.[String(params.value)] ?? options.configOptions ?? [] }
      })
      .onNotification('session/cancel', () => {
        log.cancelled++
        for (const cancel of cancels) cancel()
      })
      .onRequest('session/prompt', async ({ params, client }) => {
        const text = params.prompt.map(block => (block.type === 'text' ? block.text : '')).join('')
        if (options.stderr) stderr.write(options.stderr)
        log.prompts.push({ sessionId: params.sessionId, text })
        if (options.askPermission) {
          const answer = await client.request('session/request_permission', {
            sessionId: params.sessionId,
            toolCall: { toolCallId: 'edit-1', title: 'Edit a file' },
            options: [
              { optionId: 'no', name: 'Reject', kind: 'reject_once' },
              { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
            ],
          })
          log.permission = answer.outcome
        }
        if (options.toolCallFirst) {
          await client.notify('session/update', {
            sessionId: params.sessionId,
            update: { sessionUpdate: 'agent_message_chunk', messageId: 'checking', content: { type: 'text', text: 'Checking the diff.' } },
          })
          await client.notify('session/update', {
            sessionId: params.sessionId,
            update: { sessionUpdate: 'tool_call', toolCallId: 'read-1', title: 'Read the diff', status: 'completed' },
          })
        }
        if (options.runningTool) await startLongTool(client, params.sessionId, options.runningTool.finishAfterMs)
        if (options.failPrompt) throw new Error('Bridge error')
        if (options.hang && options.ignoreCancel) await new Promise<void>(() => undefined)
        if (options.hang) {
          await new Promise<void>(resolve => cancels.add(resolve))
          return { stopReason: 'cancelled' }
        }
        for (const chunk of options.chunks ?? [])
          await client.notify('session/update', { sessionId: params.sessionId, update: chunkUpdate(chunk) })
        const reply = options.reply ?? 'Done.'
        const half = Math.ceil(reply.length / 2)
        for (const part of options.chunks ? [] : [reply.slice(0, half), reply.slice(half)]) {
          await client.notify('session/update', {
            sessionId: params.sessionId,
            update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } },
          })
          for (const update of options.usageUpdates ?? [])
            await client.notify('session/update', {
              sessionId: update.sessionId ?? params.sessionId,
              update: { sessionUpdate: 'usage_update', used: update.used, size: update.size },
            })
        }
        return {
          stopReason: options.stopReason ?? 'end_turn',
          ...(options.meta ? { _meta: options.meta } : {}),
          ...(options.usage ? { usage: options.usage } : {}),
        }
      })
    app.connect(ndJsonStream(Writable.toWeb(stdout), Readable.toWeb(stdin) as ReadableStream<Uint8Array>))
    return child as unknown as ChildProcessWithoutNullStreams
  }

  return { spawn, log }
}

async function startLongTool(client: Pick<ClientContext, 'notify'>, sessionId: string, finishAfterMs: number | undefined): Promise<void> {
  await client.notify('session/update', {
    sessionId,
    update: { sessionUpdate: 'tool_call', toolCallId: 'long-1', title: 'Run a long command', status: 'in_progress' },
  })
  if (finishAfterMs === undefined) return
  setTimeout(() => {
    void client
      .notify('session/update', { sessionId, update: { sessionUpdate: 'tool_call_update', toolCallId: 'long-1', status: 'completed' } })
      .catch(() => undefined)
  }, finishAfterMs)
}

const promptOf = (prompt: { mode: string; content: { type: string; text?: string }[] } | null | undefined) =>
  prompt ? { systemPrompt: `${prompt.mode}: ${prompt.content.map(block => block.text ?? '').join('')}` } : {}

const chunkUpdate = (chunk: NonNullable<FakeAcpOptions['chunks']>[number]): SessionUpdate =>
  chunk.tool
    ? { sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: chunk.text, status: 'completed' }
    : {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: chunk.text },
        ...(chunk.messageId ? { messageId: chunk.messageId } : {}),
        ...(chunk.phase === undefined ? {} : { _meta: { jetbrains: { air: { version: 1, phase: chunk.phase } } } }),
      }
