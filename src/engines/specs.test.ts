import { mkdir, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'

import { afterEach, expect, it, vi } from 'vitest'

import { temporaryHome } from '../testing/harness.js'
import { ACP_COMMANDS } from './adapters/acp/process.js'
import { canRunOrchestrator } from './adapters/registry.js'
import { canSpawnDirectly, isEngineInstalled } from './specs.js'

afterEach(() => {
  vi.unstubAllEnvs()
})

it.skipIf(process.platform !== 'win32')('accepts Windows shims for workers and requires native binaries for direct launches', async () => {
  const home = await temporaryHome()
  const other = join(home, 'other')
  await mkdir(other)
  await writeFile(join(home, 'codex.cmd'), '@echo off')
  await writeFile(join(home, 'agy.bat'), '@echo off')
  await mkdir(join(home, 'codex.exe'))
  vi.stubEnv('PATH', [home, other].join(delimiter))
  vi.stubEnv('PATHEXT', '.CMD;.BAT')
  expect((['codex', 'agy', 'claude'] as const).filter(isEngineInstalled)).toEqual(['codex', 'agy'])
  expect(canSpawnDirectly('codex')).toBe(false)
  expect(canSpawnDirectly('agy')).toBe(false)
  await writeFile(join(other, 'codex.exe'), '')
  await writeFile(join(other, 'agy.com'), '')
  expect(canSpawnDirectly('codex')).toBe(true)
  expect(canSpawnDirectly('agy')).toBe(true)
})

it.skipIf(process.platform !== 'win32')(
  'checks direct ACP commands while keeping Claude and bundled Codex orchestrators available',
  async () => {
    const home = await temporaryHome()
    for (const bin of ['claude', 'codex', 'agy']) await writeFile(join(home, `${bin}.cmd`), '@echo off')
    vi.stubEnv('PATH', home)
    expect(canRunOrchestrator('claude')).toBe(true)
    expect(canRunOrchestrator('codex')).toBe(true)
    expect(ACP_COMMANDS.codex().command).toBe(process.execPath)
    expect(canRunOrchestrator('agy')).toBe(false)
    expect(() => ACP_COMMANDS.agy()).toThrow('put agy.exe or agy.com on PATH')
    await writeFile(join(home, 'agy.exe'), '')
    expect(canRunOrchestrator('agy')).toBe(true)
    expect(ACP_COMMANDS.agy().command).toBe('agy')
  },
)
