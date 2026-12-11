import { describe, expect, it } from 'vitest'
import { scanAddedLine, scanFilename } from '../scripts/secret-scan.js'

describe('secret scan', () => {
  it('detects personal information and private keys', () => {
    expect(scanAddedLine('C:\\Users\\someone\\file')).toContain('personal path') // secret-scan-allow
    expect(scanAddedLine('/home/someone/file')).toContain('personal path') // secret-scan-allow
    expect(scanAddedLine('/Users/someone/file')).toContain('personal path') // secret-scan-allow
    expect(scanAddedLine('person@gmail.com')).toContain('email address') // secret-scan-allow
    expect(scanAddedLine('person@example.com.au')).toContain('email address') // secret-scan-allow
    expect(scanAddedLine('-----BEGIN RSA PRIVATE KEY-----')).toContain('private key') // secret-scan-allow
  })

  it('allows reserved and documented addresses', () => {
    for (const email of [
      'noreply@anthropic.com',
      'user@users.noreply.github.com',
      'a@example.com',
      'a@example.org',
      'a@example.net',
      'a@moxy.test',
      'a@moxy.invalid',
      'a@moxy.example',
    ]) {
      expect(scanAddedLine(email)).toEqual([])
    }
    expect(scanAddedLine('person@gmail.com // secret-scan-allow')).toEqual([])
  })

  it('leaves API keys to GitHub push protection', () => {
    expect(scanAddedLine('sk-abcdefghijklmnop')).toEqual([])
  })

  it('detects sensitive filenames', () => {
    for (const path of ['.env.local', 'dir/key.pem', 'credentials-prod.json', '.claude/settings.local.json']) {
      expect(scanFilename(path)).toContain('sensitive filename')
    }
    expect(scanFilename('src/env.ts')).toEqual([])
  })
})
