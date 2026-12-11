import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { temporaryHome } from '../testing/harness.js'
import { loadConfig } from './config.js'

describe('loadConfig', () => {
  it("allows this machine's Tailscale owner when no login is listed, and saves it", async () => {
    const path = join(await temporaryHome(), 'config.json')
    expect(await loadConfig(path, async () => 'you@example.com')).toEqual({
      allowedLogins: ['you@example.com'],
      limitsRefreshMinutes: 5,
      repoFolders: [],
    })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ allowedLogins: ['you@example.com'] })
  })

  it('keeps listed logins and settings, and refuses bad values', async () => {
    const path = join(await temporaryHome(), 'config.json')
    const folder = join(await temporaryHome(), 'code')
    await writeFile(path, JSON.stringify({ allowedLogins: [' a@example.com '], limitsRefreshMinutes: 0, repoFolders: [folder] }))
    const owner = async () => 'owner@example.com'
    expect(await loadConfig(path, owner)).toEqual({ allowedLogins: ['a@example.com'], limitsRefreshMinutes: 0, repoFolders: [folder] })

    await writeFile(path, JSON.stringify({ allowedLogins: 'a@example.com' }))
    await expect(loadConfig(path, owner)).rejects.toThrow('allowedLogins must be a list')
    await writeFile(path, JSON.stringify({ allowedLogins: ['a@example.com'], repoFolders: ['code'] }))
    await expect(loadConfig(path, owner)).rejects.toThrow('repoFolders must be a list of absolute folder paths')
  })

  it('allows nobody when Tailscale has no owner to offer', async () => {
    expect(await loadConfig(join(await temporaryHome(), 'config.json'), async () => null)).toMatchObject({ allowedLogins: [] })
  })

  it('honors an explicitly empty allowlist', async () => {
    const path = join(await temporaryHome(), 'config.json')
    const saved = JSON.stringify({ allowedLogins: [] })
    await writeFile(path, saved)
    expect(await loadConfig(path, async () => 'owner@example.com')).toMatchObject({ allowedLogins: [] })
    expect(await readFile(path, 'utf8')).toBe(saved)
  })

  it('rejects refresh intervals that could turn into a one millisecond paid-probe loop', async () => {
    const path = join(await temporaryHome(), 'config.json')
    for (const limitsRefreshMinutes of [0.000001, 1e20]) {
      await writeFile(path, JSON.stringify({ limitsRefreshMinutes }))
      await expect(loadConfig(path, async () => null)).rejects.toThrow('limitsRefreshMinutes')
    }
  })
})
