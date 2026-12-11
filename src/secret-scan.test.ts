import { describe, expect, it } from 'vitest'
import { scanAddedLine, scanFilename } from '../scripts/secret-scan.js'

describe('secret scan', () => {
  it('detects credentials and personal information', () => {
    expect(scanAddedLine('app.ts', 'sk-abcdefghijklmnop')).toContain('API key') // secret-scan-allow
    expect(scanAddedLine('app.ts', 'ghp_abcdefghijklmnop')).toContain('GitHub token') // secret-scan-allow
    expect(scanAddedLine('app.ts', 'AKIA1234567890123456')).toContain('AWS key') // secret-scan-allow
    expect(scanAddedLine('app.ts', '-----BEGIN RSA PRIVATE KEY-----')).toContain('private key') // secret-scan-allow
    expect(scanAddedLine('app.ts', 'password = "hunter2"')).toContain('credential assignment') // secret-scan-allow
    expect(scanAddedLine('app.ts', 'C:\\Users\\someone\\file')).toContain('personal path') // secret-scan-allow
    expect(scanAddedLine('app.ts', '/home/someone/file')).toContain('personal path') // secret-scan-allow
    expect(scanAddedLine('app.ts', 'person@example.com')).toContain('email address') // secret-scan-allow
  })

  it('allows documented exceptions', () => {
    expect(scanAddedLine('app.ts', 'noreply@anthropic.com user@users.noreply.github.com')).toEqual([])
    expect(scanAddedLine('app.ts', 'person@example.com // secret-scan-allow')).toEqual([])
    expect(scanAddedLine('src/shared/config.test.ts', 'person@example.com')).toEqual([]) // secret-scan-allow
  })

  it('detects sensitive filenames', () => {
    for (const path of ['.env.local', 'dir/key.pem', 'credentials-prod.json', '.claude/settings.local.json']) {
      expect(scanFilename(path)).toContain('sensitive filename')
    }
    expect(scanFilename('src/env.ts')).toEqual([])
  })
})
