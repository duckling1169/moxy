const patterns: [string, RegExp][] = [
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['personal path', /(?:[a-zA-Z]:[\\/]Users[\\/]|\/Users\/|\/home\/)[^\\/\s]+[\\/]/],
]

const allowedEmail = /(?:@users\.noreply\.github\.com|^noreply@anthropic\.com|@example\.(?:com|org|net)|\.(?:test|invalid|example))$/i

export function scanFilename(path: string): string[] {
  const normalized = path.replaceAll('\\', '/')
  return /(?:^|\/)\.env[^/]*$/i.test(normalized) ||
    /\.pem$/i.test(normalized) ||
    /(?:^|\/)credentials[^/]*\.json$/i.test(normalized) ||
    normalized === '.claude/settings.local.json'
    ? ['sensitive filename']
    : []
}

export function scanAddedLine(line: string): string[] {
  if (line.includes('secret-scan-allow')) return []
  const matches = patterns.filter(([, pattern]) => pattern.test(line)).map(([label]) => label)
  const emails = line.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? []
  if (emails.some(email => !allowedEmail.test(email))) matches.push('email address')
  return matches
}
