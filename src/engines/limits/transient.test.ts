import { describe, expect, it } from 'vitest'

import { isTransientUsageError } from './transient.js'

describe('isTransientUsageError', () => {
  it.each([
    'codex account/rateLimits/read: failed to fetch codex rate limits: GET https://example.test/usage failed: 503 Service Unavailable; body={"detail":"Unable to check usage."}',
    'GET /usage failed: 429 Too Many Requests',
    'fetch failed: ECONNRESET',
    'read timed out',
  ])('treats an upstream outage as temporary: %s', error => {
    expect(isTransientUsageError(error)).toBe(true)
  })

  it.each([
    null,
    'not signed in',
    'GET /usage failed: 401 Unauthorized',
    'GET /usage failed: 403 Forbidden',
    'Codex reported no limits',
    'spawn codex ENOENT',
  ])('keeps a real error visible: %s', error => {
    expect(isTransientUsageError(error)).toBe(false)
  })
})
