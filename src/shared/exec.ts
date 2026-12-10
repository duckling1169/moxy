import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type ExecResult = { code: number; stdout: string; stderr: string }
type SpawnOptions = { cwd?: string; env?: Record<string, string> }
export type Exec = (command: string, args: readonly string[], options?: SpawnOptions & { timeoutMs?: number }) => Promise<ExecResult>

function resolveCommand(command: string, args: readonly string[]): [string, string[]] {
  if (process.platform === 'win32' && command.toLowerCase() === 'npm') {
    const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    if (existsSync(npmCli)) return [process.execPath, [npmCli, ...args]]
    throw new Error(`npm not found next to ${process.execPath}`)
  }
  return [command, [...args]]
}

function spawnOptions({ cwd, env }: SpawnOptions) {
  return { windowsHide: true, ...(cwd ? { cwd } : {}), ...(env ? { env: { ...process.env, ...env } } : {}) }
}

export const exec: Exec = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const [file, argv] = resolveCommand(command, args)
    const child = spawn(file, argv, { ...spawnOptions(options), stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
    const timer = options.timeoutMs
      ? setTimeout(() => {
          child.kill()
          reject(new Error(`${command} ${args.join(' ')}: timed out after ${options.timeoutMs} ms`))
        }, options.timeoutMs)
      : null
    child.on('error', error => {
      if (timer) clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      if (timer) clearTimeout(timer)
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })

export type SpawnPiped = (command: string, args: readonly string[], options?: SpawnOptions) => ChildProcessWithoutNullStreams

export const spawnPiped: SpawnPiped = (command, args, options = {}) => {
  const [file, argv] = resolveCommand(command, args)
  return spawn(file, argv, {
    ...spawnOptions(options),
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

export async function execOk(run: Exec, [command, ...args]: readonly [string, ...string[]], timeoutMs?: number): Promise<string> {
  const result = await run(command, args, timeoutMs === undefined ? {} : { timeoutMs })
  if (result.code !== 0) {
    const reason = result.stderr.trim().split(/\r?\n/).pop() || `exit ${result.code}`
    throw new Error(`${command} ${args[0] ?? ''}: ${reason}`)
  }
  return result.stdout
}

export type SpawnDetached = (command: string, args: readonly string[]) => Promise<void>

// A detached child gets its own console and process group on Windows, so it outlives a parent that exits.
export const spawnDetached: SpawnDetached = (command, args) =>
  new Promise((resolve, reject) => {
    const [file, argv] = resolveCommand(command, args)
    const child = spawn(file, argv, { detached: true, stdio: 'ignore', windowsHide: true })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
