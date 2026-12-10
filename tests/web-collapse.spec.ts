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
  const user = { role: 'user', inboxId: 1, source: 'web', text: 'Review the code', at, orchestratorTurnId: 1 } as const
  const summaryText = 'Finished checking the implementation and started filtering the detailed findings for the final shortlist'
  const attachment = { id: 'diagram', name: 'Review diagram', type: 'image/png', size: 68, path: '/diagram.png' }
  await page.route('**/api/uploads/diagram', route =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
    }),
  )
  snapshot.conversation = [
    user,
    { role: 'orchestrator', turn: { ...turn, id: 3, output: 'Starting review.' } },
    { role: 'orchestrator', turn: { ...turn, id: 4, output: 'First pass complete.' } },
    { role: 'orchestrator', turn: { ...turn, output: 'The worker is reviewing the code.', summary: summaryText, collapsed: true } },
    {
      role: 'orchestrator',
      turn: {
        ...turn,
        attachments: [attachment],
        id: 2,
        output:
          'Progress prose\n[[collapse: Best next step is automatic failover]]\n# **Review findings**\n\n[[details]]\nSupporting evidence\n[[/details]]\n\nWant failover as the first next-priority round?',
      },
    },
  ]
  await page.route('**/api/state', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(snapshot) + '\n\n' }),
  )
  await page.goto('/')
  const report = page.getByTestId('moxy-message').last()
  const image = report.getByRole('img', { name: 'Review diagram' })
  const evidence = report.getByText('Supporting evidence')
  const question = report.getByText('Want failover as the first next-priority round?')
  const details = report.locator('details')
  await expect(details).not.toHaveAttribute('open')
  await expect(question).toBeVisible()
  await expect(report).not.toContainText('[[collapse:')
  await expect(report).not.toContainText('[[details]]')
  await expect(report).not.toContainText('[[/details]]')
  await expect(evidence).toBeHidden()
  expect(
    await report.evaluate(el => {
      const text = el.textContent
      return (
        text.indexOf('Review findings') < text.indexOf('Supporting evidence') &&
        text.indexOf('Supporting evidence') < text.indexOf('Want failover')
      )
    }),
  ).toBe(true)
  await expect(report.getByRole('heading', { name: 'Review findings' })).toBeVisible()
  await page.screenshot({ path: isMobile ? 'test-results/collapse-phone.png' : 'test-results/collapse-desktop.png' })
  await report.getByText('Details', { exact: true }).click()
  await expect(evidence).toBeVisible()
  await expect(question).toBeVisible()
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1)
  await expect(report.getByRole('link', { name: 'Review diagram' })).toHaveAttribute('href', '/api/uploads/diagram')
  const group = page.getByRole('button', { name: /3 earlier updates · Finished checking/ })
  await expect(group).toHaveCount(1)
  await expect(page.getByTestId('moxy-message')).toHaveCount(1)
  await expect(report.getByRole('heading', { name: 'Review findings' })).toBeVisible()
  const geometry = await group.getByText(summaryText).evaluate(el => ({
    truncated: el.scrollWidth > el.clientWidth,
    single: getComputedStyle(el).whiteSpace === 'nowrap',
    fits: document.documentElement.scrollWidth <= innerWidth && el.getBoundingClientRect().right <= innerWidth,
  }))
  expect(geometry.single && geometry.fits).toBe(true)
  if (isMobile) expect(geometry.truncated).toBe(true)
  await group.click()
  await expect(page.getByTestId('moxy-message')).toHaveCount(4)
  await page.reload()
  await expect(page.getByText('The worker is reviewing the code.')).toBeVisible()
  await page.getByRole('button', { name: 'Hide 3 earlier updates' }).click()
  await expect(page.getByTestId('moxy-message')).toHaveCount(1)
  const heading = report.getByRole('heading', { name: 'Review findings' })
  await expect(heading).toBeVisible()
  await expect(group).toBeVisible()
})
