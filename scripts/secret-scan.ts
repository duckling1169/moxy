const fixturePaths = new Set([
  'scripts/web-preview.ts',
  'src/contracts/state-delta.test.ts',
  'src/platform/install.test.ts',
  'src/platform/push.test.ts',
  'src/shared/config.test.ts',
  'src/shared/settings.test.ts',
  'src/testing/test-moxy.ts',
  'src/web/learn-routes.test.ts',
  'src/web/preview.test.ts',
  'src/web/push.test.ts',
  'src/web/server.test.ts',
  'tests/fixtures/recovery-server.ts',
  'tests/web-access.spec.ts',
  'tests/web-paging.spec.ts',
  'web/src/lib/live-state-store.test.ts',
])

const patterns: [string, RegExp][] = [
  ['API key', /\bsk-[a-zA-Z0-9_-]{10,}\b/],
  ['GitHub token', /\b(?:ghp_[a-zA-Z0-9]{10,}|github_pat_[a-zA-Z0-9_]{10,})\b/],
  ['AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['credential assignment', /\b(?:password|secret|token)[\w-]*\s*[=:]\s*['"][^'"\s]{3,}['"]/i],
  ['personal path', /(?:[a-zA-Z]:[\\/]Users[\\/]|\/Users\/|\/home\/)[^\\/\s]+[\\/]/],
]

export function scanFilename(path: string): string[] {
  const normalized = path.replaceAll('\\', '/')
  return /(?:^|\/)\.env[^/]*$/i.test(normalized) ||
    /\.pem$/i.test(normalized) ||
    /(?:^|\/)credentials[^/]*\.json$/i.test(normalized) ||
    normalized === '.claude/settings.local.json'
    ? ['sensitive filename']
    : []
}

export function scanAddedLine(path: string, line: string): string[] {
  if (line.includes('secret-scan-allow') || fixturePaths.has(path.replaceAll('\\', '/'))) return []
  const matches = patterns.filter(([, pattern]) => pattern.test(line)).map(([label]) => label)
  const emails = line.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? []
  if (emails.some(email => !email.toLowerCase().endsWith('@users.noreply.github.com') && email.toLowerCase() !== 'noreply@anthropic.com'))
    matches.push('email address')
  return matches
}
