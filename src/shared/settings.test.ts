import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { temporaryHome } from '../testing/harness.js'
import { Settings } from './settings.js'

it('persists limits timing without replacing identity or other config, then publishes the change', async () => {
  const path = join(await temporaryHome(), 'config.json')
  await writeFile(path, JSON.stringify({ allowedLogins: ['you@example.com'], extra: true }))
  const settings = new Settings(path, { limitsRefreshMinutes: 5 })
  const changes: unknown[] = []
  settings.on('change', value => changes.push(value))
  expect(await settings.update({ limitsRefreshMinutes: 0 })).toEqual({ limitsRefreshMinutes: 0 })
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ allowedLogins: ['you@example.com'], extra: true, limitsRefreshMinutes: 0 })
  expect(changes).toEqual([{ limitsRefreshMinutes: 0 }])
  await expect(settings.update({ limitsRefreshMinutes: -1 })).rejects.toThrow('limitsRefreshMinutes')
  await expect(settings.update({ limitsRefreshMinutes: 0.000001 })).rejects.toThrow('limitsRefreshMinutes')
  await expect(settings.update({ limitsRefreshMinutes: 1e20 })).rejects.toThrow('limitsRefreshMinutes')
  expect(settings.current()).toEqual({ limitsRefreshMinutes: 0 })
})
