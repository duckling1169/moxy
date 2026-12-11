import { expect, test } from '@playwright/test'
import type { Message, Snapshot } from '../src/contracts/api.js'

test('shows a preference row that expands to the version text and survives reload', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  const at = '2026-12-10T15:37:00Z'
  const event = (id: number, action: 'created' | 'updated' | 'deleted', text: string): Message => ({
    role: 'event',
    id,
    action,
    preferenceId: 1,
    name: 'Process',
    revision: id,
    text,
    at,
  })
  snapshot.conversation = [
    { role: 'user', inboxId: 1, source: 'web', text: 'Change the rule', at: '2026-12-10T15:36:00Z', orchestratorTurnId: null },
    event(1, 'created', 'Ask before pushing.'),
    event(2, 'updated', 'Ask before pushing, and again before merging.'),
    event(3, 'deleted', 'Ask before pushing, and again before merging.'),
  ]
  await page.route('**/api/state', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(snapshot) + '\n\n' }),
  )
  for (const visit of [0, 1]) {
    if (visit) await page.reload()
    else await page.goto('/')
    const rows = page.getByTestId('preference-event')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('Preference added · Process')
    await expect(rows.nth(1)).toContainText('Preference updated · Process')
    await expect(rows.nth(2)).toContainText('Preference removed · Process')
    await expect(page.getByText('Ask before pushing.')).toBeHidden()
    await rows.nth(0).getByRole('button').click()
    await expect(rows.nth(0).getByText('Ask before pushing.')).toBeVisible()
    await rows.nth(0).getByRole('button').click()
    await expect(page.getByText('Ask before pushing.')).toBeHidden()
  }
  const box = await page.getByTestId('preference-event').first().boundingBox()
  expect(box?.width ?? 0).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
})
