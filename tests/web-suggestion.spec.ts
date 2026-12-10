import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

const at = '2026-11-21T12:00:00Z'
const FALLBACKS = [
  "What's next?",
  'Anything to build?',
  'Check on something?',
  'What needs doing?',
  'Any bugs to chase?',
  'Review something?',
  'Start a task?',
  'What are we on?',
]

async function open(page: Page, suggestion: string | null) {
  await page.emulateMedia({ colorScheme: 'dark' })
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  snapshot.conversation = [
    { role: 'user', inboxId: 1, source: 'web', text: 'Status?', at, orchestratorTurnId: 1 },
    {
      role: 'orchestrator',
      turn: {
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
        output: 'All quiet.',
        suggestion,
      },
    },
  ]
  await page.route('**/api/state', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/events', route =>
    route.fulfill({ contentType: 'text/event-stream', body: 'event: state\ndata: ' + JSON.stringify(snapshot) + '\n\n' }),
  )
  await page.goto('/')
  return page.getByTestId('message-box')
}

test('shows the suggestion and Tab fills it on desktop', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Tab is a desktop shortcut')
  const box = await open(page, 'merge the worker')
  const input = box.getByRole('textbox')
  await expect(input).toHaveAttribute('placeholder', 'merge the worker')
  await page.screenshot({ path: 'test-results/suggestion-desktop.png' })
  await input.focus()
  await page.keyboard.press('Tab')
  await expect(input).toHaveValue('merge the worker')
  await expect(box.getByRole('button', { name: 'Use suggestion' })).toHaveCount(0)
})

test('the fill button works at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const box = await open(page, 'merge the worker')
  const input = box.getByRole('textbox')
  await input.click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('')
  await page.screenshot({ path: 'test-results/suggestion-phone.png' })
  await box.getByRole('button', { name: 'Use suggestion' }).click()
  await expect(input).toHaveValue('merge the worker')
  await expect(box.getByRole('button', { name: 'Use suggestion' })).toHaveCount(0)
})

test('falls back to a casual placeholder without a suggestion', async ({ page }) => {
  const box = await open(page, null)
  const placeholder = await box.getByRole('textbox').getAttribute('placeholder')
  expect(FALLBACKS).toContain(placeholder)
  await expect(box.getByRole('button', { name: 'Use suggestion' })).toHaveCount(0)
})
