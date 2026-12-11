import { describe, expect, it, vi } from 'vitest'

import type { Exec } from '../../../shared/exec.js'
import { claudeSettings } from './plugins.js'

const reply = (stdout: string, code = 0): Exec => vi.fn(() => Promise.resolve({ code, stdout, stderr: '' }))

describe('claudeSettings', () => {
  it('applies the Claude Code setting and disables every installed plugin with one listing', async () => {
    const run = reply(JSON.stringify([{ id: 'a@x' }, { id: 'b@y' }, {}]))
    const settings = claudeSettings(run)
    const expected = JSON.stringify({ autoMemoryEnabled: false, enabledPlugins: { 'a@x': false, 'b@y': false } })
    expect(await settings()).toBe(expected)
    expect(await settings()).toBe(expected)
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('claude', ['plugin', 'list', '--json'], { timeoutMs: 30_000 })
  })

  it('applies the Claude Code setting when there are no plugins or the listing fails', async () => {
    const expected = JSON.stringify({ autoMemoryEnabled: false })
    expect(await claudeSettings(reply('[]'))()).toBe(expected)
    expect(await claudeSettings(reply('', 1))()).toBe(expected)
    expect(await claudeSettings(reply('nope'))()).toBe(expected)
  })
})
