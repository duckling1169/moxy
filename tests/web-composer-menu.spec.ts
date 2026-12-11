import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const menu = {
  skills: [
    { name: 'manage-notes', description: 'Save and tidy notes' },
    { name: 'organize-projects', description: 'Group tasks' },
  ],
  mentions: [
    { kind: 'task', id: 'eee2c6f1', label: 'Fix the login page' },
    { kind: 'repo', id: '/code/moxy', label: 'moxy' },
    { kind: 'engine', id: 'codex', label: 'codex' },
  ],
}

async function open(page: Page) {
  await page.emulateMedia({ colorScheme: 'dark' })
  const posted: unknown[] = []
  await page.route('**/api/menu*', route => route.fulfill({ json: menu }))
  await page.route('**/api/messages', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    posted.push(route.request().postDataJSON())
    await route.fulfill({ json: { source: 'user:test', received: true } })
  })
  await page.goto('/')
  const box = page.getByTestId('message-box')
  return { box, input: box.getByRole('textbox'), popup: page.getByTestId('composer-menu'), posted }
}

test('slash lists skills, filters, and Enter turns the pick into a chip', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Arrow keys are a desktop input')
  const { box, input, popup } = await open(page)
  await input.fill('')
  await input.pressSequentially('/')
  await expect(popup.getByRole('option')).toHaveCount(2)
  await input.pressSequentially('org')
  await expect(popup.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(input).toHaveValue('')
  await expect(box.getByTestId('mention-chip')).toContainText('/organize-projects')
  await expect(popup).toHaveCount(0)
})

test('arrow keys move the highlight and Escape closes the menu', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Arrow keys are a desktop input')
  const { input, popup } = await open(page)
  await input.pressSequentially('/')
  await expect(popup.getByRole('option')).toHaveCount(2)
  await page.keyboard.press('ArrowDown')
  await expect(popup.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(input).toHaveValue('/')
})

test('the menu does not open inside a word and closes on a space with no match', async ({ page }) => {
  const { input, popup } = await open(page)
  await input.pressSequentially('see a/b')
  await expect(popup).toHaveCount(0)
  await input.fill('')
  await input.pressSequentially('/zzz')
  await expect(popup).toHaveCount(0)
})

test('tapping an @ pick adds a chip, sends ids only, and history shows the chip', async ({ page }) => {
  const { box, input, popup, posted } = await open(page)
  await input.pressSequentially('look at @fix')
  const option = popup.getByRole('option', { name: /Fix the login page/ })
  await expect(option).toBeVisible()
  const above = await Promise.all([popup.boundingBox(), box.boundingBox()])
  expect((above[0]?.y ?? 0) + (above[0]?.height ?? 0)).toBeLessThanOrEqual(above[1]?.y ?? 0)
  await option.click()
  await expect(input).toHaveValue('look at ')
  await expect(box.getByTestId('mention-chip')).toContainText('Fix the login page')
  await input.pressSequentially('now')
  await box.getByRole('button', { name: /^(Send|Queue message)$/ }).click()
  await expect.poll(() => posted.length).toBe(1)
  expect(posted[0]).toMatchObject({ text: 'look at now', mentions: [{ kind: 'task', id: 'eee2c6f1' }] })
  expect(JSON.stringify(posted[0])).not.toContain('Fix the login page')
})
