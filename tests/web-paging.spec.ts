import { expect, test } from '@playwright/test'

import type { Message, Snapshot } from '../src/contracts/api.js'

function makeMessages(start: number, count: number): Message[] {
  const entries: Message[] = []
  for (let i = start; i < start + count; i++) {
    const at = new Date(Date.UTC(2026, 10, 20, 12, 0, i)).toISOString()
    entries.push({
      role: 'user',
      inboxId: i,
      source: `user:${i}`,
      text: `History message ${i} — padding text to ensure scrollable conversation height`,
      at,
      orchestratorTurnId: null,
    })
  }
  return entries
}

function mockSnapshot(conversation: Message[], conversationCursor: string | null): Snapshot {
  return {
    revision: 1,
    login: 'preview@example.com',
    host: 'test-host',
    orchestrator: { engine: 'claude', model: null, effort: null },
    settings: { limitsRefreshMinutes: 5 },
    limits: [],
    conversation,
    conversationCursor,
    tasks: [],
    completedTaskCount: 0,
    workers: [],
    standaloneWorkerCount: 0,
    learnTopics: [],
    learnHomeRunning: false,
  }
}

test('loads older conversation pages on scroll-up while keeping scroll position stable', async ({ page }) => {
  const recent = makeMessages(31, 30)
  const older = makeMessages(1, 30)
  const initial = mockSnapshot(recent, 'cursor-page-1')

  await page.route('**/api/events', route =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
      body: `retry: 60000\n\nevent: state\ndata: ${JSON.stringify(initial)}\n\n`,
    }),
  )
  await page.route('**/api/state', route => route.fulfill({ status: 200, json: initial }))
  await page.route('**/api/conversation*', route => {
    const url = new URL(route.request().url())
    expect(url.searchParams.get('before')).toBe('cursor-page-1')
    return route.fulfill({ status: 200, json: { entries: older, cursor: null } })
  })

  await page.goto('/')
  const anchor = page.getByTestId('user-message').filter({ hasText: 'History message 31 —' })
  await expect(page.getByTestId('user-message')).toHaveCount(30)
  await expect(page.getByRole('button', { name: 'Load older messages' })).toBeVisible()

  const scroller = page.locator('main > div.overflow-auto').first()
  const beforeTop = await scroller.evaluate(el => {
    el.scrollTop = 180
    el.dispatchEvent(new Event('scroll'))
    return el.scrollTop
  })
  expect(beforeTop).toBe(180)

  const anchorBefore = await anchor.boundingBox()
  await scroller.evaluate(el => {
    el.scrollTop = 40
    el.dispatchEvent(new Event('scroll'))
  })

  await expect(page.getByTestId('user-message')).toHaveCount(60)
  await expect(page.getByRole('button', { name: 'Load older messages' })).toHaveCount(0)

  const scrollAfter = await scroller.evaluate(el => el.scrollTop)
  expect(scrollAfter).toBeGreaterThan(200)
  if (anchorBefore) {
    const anchorAfter = await anchor.boundingBox()
    expect(anchorAfter).not.toBeNull()
    if (anchorAfter) expect(Math.abs(anchorAfter.y - anchorBefore.y)).toBeLessThan(200)
  }

  await scroller.evaluate(el => {
    el.scrollTop = 0
  })
  await expect(page.getByTestId('user-message').filter({ hasText: 'History message 1 —' })).toBeVisible()
})
