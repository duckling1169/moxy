import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

test('completed answer keeps progress and quota diagnostics accessible', async ({ page, isMobile }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  const state = (await (await page.request.get('/api/state')).json()) as Snapshot
  const at = '2026-12-10T15:37:00Z'
  state.conversation = [
    { role: 'user', inboxId: 1, source: 'web', text: 'Check the release', at, orchestratorTurnId: 1 },
    {
      role: 'orchestrator',
      turn: {
        id: 1,
        engine: 'codex',
        model: 'gpt-6.2-astra',
        effort: null,
        status: 'completed',
        retried: false,
        recovery: null,
        error: null,
        startedAt: at,
        endedAt: at,
        progress: ['Checking the release.', 'Running tests.'],
        output: 'The release checks passed.\n\n[[details]]\nAll checks completed.\n[[/details]]\n\nReady to publish?',
      },
    },
  ]
  const entry = state.limits.find(item => item.engine === 'codex')
  if (!entry) throw new Error('Missing Codex reading')
  for (const limit of entry.limits) limit.stale = true
  Object.assign(entry, { error: 'codex account/rateLimits/read: GET /usage failed: 503 Service Unavailable', temporary: true })
  await page.route('**/api/state', route => route.fulfill({ json: state }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(state) + '\n\n' }),
  )
  await page.goto('/')
  const report = page.getByTestId('moxy-message')
  await expect(report.getByText('Ready to publish?')).toBeVisible()
  await expect(report.getByText('Checking the release.', { exact: false })).toBeHidden()
  await expect(report.getByText('All checks completed.')).toBeHidden()
  await report.getByText('Details', { exact: true }).click()
  await expect(report.getByText('All checks completed.')).toBeVisible()
  await report.getByText('Details', { exact: true }).click()
  const device = isMobile ? 'phone' : 'desktop'
  await page.screenshot({ path: 'test-results/final-' + device + '.png' })
  await report.getByText('Progress', { exact: true }).click()
  await expect(report.getByText(/Running tests/)).toBeVisible()
  await page.screenshot({ path: 'test-results/progress-' + device + '.png' })
  await report.getByText('Progress', { exact: true }).click()
  if (isMobile) await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Limits', exact: true }).click()
  const summary = page
    .getByText(/Usage temporarily unavailable/)
    .filter({ visible: true })
    .first()
  await expect(summary).toBeVisible()
  await page.screenshot({ path: 'test-results/usage-' + device + '.png' })
  await summary.click()
  await expect(
    page
      .getByText(entry.error ?? '', { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
})
