import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

test('folds progress and remembers manual choices at the current width', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' })
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  const at = '2026-11-21T12:00:00Z'
  const turn = {
    id: 1,
    engine: 'codex',
    model: null,
    effort: null,
    status: 'completed',
    startedAt: at,
    endedAt: at,
    error: null,
    recovery: null,
    retried: false,
  } as const
  snapshot.conversation = [
    { role: 'orchestrator', turn: { ...turn, output: 'The worker is reviewing the code.', summary: 'Started review', collapsed: true } },
    { role: 'orchestrator', turn: { ...turn, id: 2, output: '# **Review findings**\n\n' + 'Review details. '.repeat(25) } },
  ]
  await page.route('**/api/state', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(snapshot) + '\n\n' }),
  )
  await page.goto('/')
  const [status, report] = [page.getByTestId('moxy-message').nth(0), page.getByTestId('moxy-message').nth(1)]
  const summary = status.getByRole('button', { name: /Started review/ })
  await expect(summary).toBeVisible()
  await expect(status.getByText('The worker is reviewing the code.')).toHaveCount(0)
  await summary.click()
  await expect(status.getByText('The worker is reviewing the code.')).toBeVisible()
  await status.getByRole('button', { name: 'Collapse message' }).click()
  await report.getByRole('button', { name: 'Collapse message' }).click()
  await page.reload()
  const heading = report.getByRole('heading', { name: 'Review findings' })
  await expect(heading).toHaveCount(0)
  const preview = report.getByRole('button', { name: /Review findings/ })
  await expect(preview).toBeVisible()
  expect(
    await preview.evaluate(el => el.getBoundingClientRect().height < 48 && el.getBoundingClientRect().right <= window.innerWidth),
  ).toBe(true)
  await preview.click()
  await expect(heading).toBeVisible()
  await expect(summary).toBeVisible()
})
