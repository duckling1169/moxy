import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { Limit } from '../../contracts/api.js'
import { lastLine } from '../../shared/errors.js'
import { exec as defaultExec, execOk, spawnPiped as defaultSpawn } from '../../shared/exec.js'
import type { Exec, SpawnPiped } from '../../shared/exec.js'
import { inTempFolder } from '../../shared/files.js'
import { requireDirectBinary } from '../specs.js'
import { parseAgyUsage, parseClaudeRateLimit, parseCodexRateLimits } from './parse.js'

export const LIMIT_ENGINES = ['codex', 'agy', 'claude'] as const
export type LimitEngine = (typeof LIMIT_ENGINES)[number]

export interface LimitReaders {
  codex(): Promise<Limit[] | null>
  agy(): Promise<Limit[] | null>
  claude(): Promise<Limit[] | null>
}

const CODEX_TIMEOUT_MS = 30_000
const AGY_TIMEOUT_MS = 100_000
const CLAUDE_TIMEOUT_MS = 120_000
const CLAUDE_PROBE_MODEL = 'haiku'
const CLAUDE_PROBE_PROMPT = 'Reply with OK.'

export type CliLimitReadersOptions = { exec?: Exec; spawn?: SpawnPiped; now?: () => Date; directBinary?: (engine: LimitEngine) => string }

export class CliLimitReaders implements LimitReaders {
  private readonly run: Exec
  private readonly spawn: SpawnPiped
  private readonly now: () => Date
  private readonly directBinary: (engine: LimitEngine) => string
  private codexCommand: Promise<[string, string[]]> | null = null

  constructor(options: CliLimitReadersOptions = {}) {
    this.run = options.exec ?? defaultExec
    this.spawn = options.spawn ?? defaultSpawn
    this.now = options.now ?? (() => new Date())
    this.directBinary = options.directBinary ?? requireDirectBinary
  }

  private resolveCodex(): Promise<[string, string[]]> {
    this.codexCommand ??= codexCli(this.run)
    return this.codexCommand
  }

  async codex(): Promise<Limit[] | null> {
    const [command, prefix] = await this.resolveCodex()
    const binary = command === 'codex' ? this.directBinary('codex') : command
    const result = await inTempFolder(cwd =>
      codexRpc(this.spawn, {
        command: binary,
        args: [...prefix, 'app-server'],
        method: 'account/rateLimits/read',
        params: { excludeResetCreditDetails: true },
        cwd,
      }),
    )
    return parseCodexRateLimits(result, this.now().toISOString())
  }

  async agy(): Promise<Limit[] | null> {
    const binary = this.directBinary('agy')
    const out = await inTempFolder(cwd =>
      this.run(binary, ['-p', '/usage', '--output-format', 'json', '--print-timeout', '90s'], {
        timeoutMs: AGY_TIMEOUT_MS,
        cwd,
        // https://antigravity.google/docs/cli/troubleshooting#resolve-self-updater-locks-and-failures
        env: process.platform === 'win32' ? { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } : undefined,
      }),
    )
    const limits = parseAgyUsage(out.stdout, this.now().toISOString())
    if (!limits && out.code !== 0) throw new Error(`agy /usage: ${lastLine(out.stderr) || `exit ${out.code}`}`)
    return limits
  }

  async claude(): Promise<Limit[] | null> {
    const binary = this.directBinary('claude')
    const args = [
      '-p',
      CLAUDE_PROBE_PROMPT,
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      CLAUDE_PROBE_MODEL,
      '--tools',
      '',
      '--strict-mcp-config',
      '--no-session-persistence',
    ]
    const out = await inTempFolder(cwd => this.run(binary, args, { timeoutMs: CLAUDE_TIMEOUT_MS, cwd }))
    const limits = parseClaudeRateLimit(out.stdout, this.now().toISOString())
    if (!limits && out.code !== 0) throw new Error(`claude probe: ${lastLine(out.stderr) || `exit ${out.code}`}`)
    return limits
  }
}

function codexCli(run: Exec): Promise<[string, string[]]> {
  return execOk(run, ['npm', 'root', '-g'], 30_000).then(
    out => {
      const cli = join(out.trim(), '@openai', 'codex', 'bin', 'codex.js')
      return existsSync(cli) ? [process.execPath, [cli]] : ['codex', []]
    },
    () => ['codex', []],
  )
}

type RpcMessage = { id?: unknown; result?: unknown; error?: { message?: unknown } }

function parseRpcLine(line: string): RpcMessage | null {
  if (!line) return null
  try {
    return JSON.parse(line) as RpcMessage
  } catch {
    return null
  }
}

function handleRpcMessage(
  message: RpcMessage,
  handlers: { method: string; params: unknown; send: (payload: unknown) => void; finish: (error: Error | null, value?: unknown) => void },
): boolean {
  if (message.error && (message.id === 1 || message.id === 2)) {
    const reason = typeof message.error.message === 'string' ? message.error.message : JSON.stringify(message.error)
    handlers.finish(new Error(`codex ${message.id === 1 ? 'initialize' : handlers.method}: ${reason}`))
    return true
  }
  if (message.id === 1) {
    handlers.send({ method: 'initialized' })
    handlers.send({ id: 2, method: handlers.method, params: handlers.params })
  } else if (message.id === 2) {
    handlers.finish(null, message.result)
    return true
  }
  return false
}

type CodexRpcCall = {
  command: string
  args: readonly string[]
  method: string
  params: unknown
  cwd?: string
}

export function codexRpc(spawn: SpawnPiped, { command, args, method, params, cwd }: CodexRpcCall): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, cwd ? { cwd } : {})
    let buffer = ''
    let stderr = ''
    let settled = false
    const finish = (error: Error | null, value?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdin.end()
      const stop =
        process.platform === 'win32' && child.pid !== undefined && child.exitCode === null
          ? defaultExec('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeoutMs: 5000 }).then(() => undefined)
          : Promise.resolve()
      void stop
        .catch(() => undefined)
        .finally(() => {
          if (child.exitCode === null) child.kill()
          if (error) reject(error)
          else resolve(value)
        })
    }
    const timer = setTimeout(() => finish(new Error(`codex ${method}: no answer within ${CODEX_TIMEOUT_MS / 1000} s`)), CODEX_TIMEOUT_MS)
    const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`)

    child.on('error', error => finish(error))
    child.on('close', code => finish(new Error(`codex app-server exited (${code ?? 'signal'}) before answering: ${lastLine(stderr)}`)))
    child.stdin.on('error', () => undefined)
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-4000)))
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk
      let newline: number
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        const message = parseRpcLine(line)
        if (message && handleRpcMessage(message, { method, params, send, finish })) return
      }
    })

    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'moxy', title: 'Moxy', version: '0.0.0' }, capabilities: null } })
  })
}
