import { describe, expect, it, vi } from 'vitest'

import type { Exec } from '../../../shared/exec.js'
import { pluginsOffSettings } from './plugins.js'

const reply = (stdout: string, code = 0): Exec => vi.fn(() => Promise.resolve({ code, stdout, stderr: '' }))

describe('pluginsOffSettings', () => {
  it('turns off every installed plugin and lists them once', async () => {
    const run = reply(JSON.stringify([{ id: 'a@x' }, { id: 'b@y' }, {}]))
    const settings = pluginsOffSettings(run)
    const expected = JSON.stringify({ enabledPlugins: { 'a@x': false, 'b@y': false } })
    expect(await settings()).toBe(expected)
    expect(await settings()).toBe(expected)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('claude', ['plugin', 'list', '--json'], { timeoutMs: 30_000 })
  })

  it('adds no settings when there are no plugins or the listing fails', async () => {
    expect(await pluginsOffSettings(reply('[]'))()).toBeUndefined()
    expect(await pluginsOffSettings(reply('', 1))()).toBeUndefined()
    expect(await pluginsOffSettings(reply('nope'))()).toBeUndefined()
  })
})
