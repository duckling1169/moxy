import { spawn } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'

import { exec } from './exec.js'

vi.mock('node:child_process', { spy: true })

describe('exec', () => {
  it('merges command-specific environment overrides into the spawn options', async () => {
    const env = { MOXY_TEST_EXEC: 'child' }
    vi.stubEnv('MOXY_TEST_EXEC', 'parent')
    vi.stubEnv('MOXY_TEST_INHERITED', 'inherited')
    try {
      const args = ['-p', 'process.env.MOXY_TEST_EXEC']
      const result = await exec(process.execPath, args, { env, timeoutMs: 5_000 })
      expect(result).toEqual({ code: 0, stdout: 'child\n', stderr: '' })
      const options = vi.mocked(spawn).mock.lastCall?.[2]
      expect(options?.windowsHide).toBe(true)
      expect(options?.stdio).toEqual(['ignore', 'pipe', 'pipe'])
      expect(options?.env?.MOXY_TEST_EXEC).toBe('child')
      expect(options?.env?.MOXY_TEST_INHERITED).toBe('inherited')
      expect(process.env.MOXY_TEST_EXEC).toBe('parent')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
