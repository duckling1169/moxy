import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

test('hides silent replies, shows a fallback for the user own message, and has no Progress fold', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  const at = '2026-12-10T15:37:00Z'
  const turn = {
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
    { role: 'user', inboxId: 1, source: 'web', text: 'Check the release', at, orchestratorTurnId: 1 },
    { role: 'orchestrator', turn: { ...turn, id: 1, output: '[[silent]]' } },
    { role: 'orchestrator', turn: { ...turn, id: 2, output: ' [[silent]]\n' } },
    {
      role: 'orchestrator',
      turn: {
        ...turn,
        id: 3,
        progress: ['Running tests.'],
        output: '[[collapse: Done]]\nThe release is ready.\n[[details]]\nAll checks completed.',
      },
    },
  ]
  await page.route('**/api/state', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(snapshot) + '\n\n' }),
  )
  await page.goto('/')
  const replies = page.getByTestId('moxy-message')
  await expect(replies).toHaveCount(2)
  await expect(replies.first()).toHaveText('(no reply)')
  await expect(page.getByText('[[silent]]')).toHaveCount(0)
  const report = replies.last()
  await expect(report.getByText('The release is ready.')).toBeVisible()
  await expect(report).not.toContainText('[[')
  await expect(report.getByText('All checks completed.')).toBeHidden()
  await report.getByText('Details', { exact: true }).click()
  await expect(report.getByText('All checks completed.')).toBeVisible()
  await expect(report.getByText('Progress', { exact: true })).toHaveCount(0)
  await expect(report.getByText('Running tests.')).toHaveCount(0)
})
