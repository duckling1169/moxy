import { expect, test } from '@playwright/test'

import type { Snapshot } from '../src/contracts/api.js'
import { isMobile, sectionNavigation } from './viewport.js'

test('the theme setting switches to light', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('radiogroup', { name: 'Accent colour' }).getByRole('radio', { name: 'Green', exact: true })).toBeChecked()
  await page.getByRole('radio', { name: 'Light' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('radio', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test('accent presets apply across Moxy and Learn and persist per device', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const accents = page.getByRole('radiogroup', { name: 'Accent colour' })
  await expect(accents.getByRole('radio')).toHaveCount(7)
  await expect(accents.getByRole('radio', { name: 'Green', exact: true })).toBeChecked()
  const initial = await page.locator('html').evaluate(element => getComputedStyle(element).getPropertyValue('--app-accent'))
  await accents.getByRole('radio', { name: 'Violet', exact: true }).click()
  await expect(accents.getByRole('radio', { name: 'Violet', exact: true })).toBeChecked()
  const changed = await page.locator('html').evaluate(element => getComputedStyle(element).getPropertyValue('--app-accent'))
  expect(changed).not.toBe(initial)
  expect(await page.evaluate(() => localStorage.getItem('moxy:accent'))).toBe('violet')
  await page.reload()
  await expect(accents.getByRole('radio', { name: 'Violet', exact: true })).toBeChecked()
  const learn = sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true })
  await learn.click()
  const toggle = page.getByRole('banner').getByRole('button', { name: 'Hide map' })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  const accent = await learn.evaluate(element => getComputedStyle(element).color)
  await expect(toggle).toHaveCSS('color', accent)
  await expect(send).toHaveCSS('background-color', accent)
  const circle = page
    .getByRole('region', { name: 'Topic map' })
    .getByRole('button', { name: 'Science', exact: true })
    .locator('circle')
    .last()
  const fill = await circle.evaluate(element => getComputedStyle(element).fill)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await accents.getByRole('radio', { name: 'Teal', exact: true }).click()
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  expect(await circle.evaluate(element => getComputedStyle(element).fill)).toBe(fill)
  await page.evaluate(() => localStorage.setItem('moxy:accent', 'default'))
  await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(accents.getByRole('radio', { name: 'Monochrome', exact: true })).toBeChecked()
})

test('the layout never scrolls sideways', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
})

test('the ACP catalog supplies next-turn models and effort choices', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Next-turn model:/ }).click()
  await page.getByRole('menuitemradio', { name: 'Claude Sonnet preview' }).click()
  await expect(page.getByRole('button', { name: 'Next-turn model: Claude Sonnet preview' })).toBeVisible()
  await page.getByRole('button', { name: /^Next-turn effort:/ }).click()
  await page.getByRole('menuitemradio', { name: 'High', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Next-turn effort: High' })).toBeVisible()
})

test('compact sidebar and full-screen limits page show reset times, stale flags, errors, and tappable recheck', async ({ page }) => {
  await page.goto('/')
  if (!isMobile(page)) {
    const resize = page.getByRole('separator', { name: 'Resize tasks' })
    await resize.focus()
    for (let step = 0; step < 4; step++) await resize.press('ArrowLeft')
    const compact = page.getByRole('region', { name: 'Engine limits' }).filter({ visible: true })
    await expect(compact).toHaveAttribute('data-mode', 'compact')
    const claude = compact.getByRole('row', { name: 'Claude limits', exact: true })
    await expect(claude).toBeVisible()
    await expect(compact.locator('details, summary')).toHaveCount(0)
    const fiveHour = claude.getByLabel('5h limit remaining')
    await expect(fiveHour).toContainText(/(?:65|58)%/)
    for (const label of ['Engine', 'Last checked', '5h left', '7d left']) {
      await expect(compact.getByRole('columnheader', { name: label, exact: true })).toHaveCount(1)
    }
    const checkedHeading = compact.getByRole('columnheader', { name: 'Last checked', exact: true })
    expect(
      await checkedHeading.evaluate(heading => {
        const text = document.createRange()
        text.selectNodeContents(heading)
        return text.getClientRects().length
      }),
    ).toBe(1)
    await expect(claude.getByLabel('7d limit remaining')).toContainText('28%')
    await expect(fiveHour).toHaveAttribute('title', /Resets.*Observed/)
    await expect(compact.getByText('Antigravity limits temporarily unavailable')).toBeVisible()
    await expect(compact.getByRole('button', { name: 'Recheck', exact: true })).toHaveCount(1)
    await expect(claude.getByRole('button', { name: 'Check Claude' })).toBeVisible()
    await expect(compact.getByText(/Claude is checked only/)).toHaveCount(0)
    const engine = await claude.getByText('Claude', { exact: true }).filter({ visible: true }).boundingBox()
    const checked = await claude.locator('time').boundingBox()
    const usage = await fiveHour.boundingBox()
    if (!engine || !checked || !usage) throw new Error('Expected compact limit bounding boxes')
    expect(checked.x).toBeGreaterThan(engine.x)
    expect(checked.x + checked.width).toBeLessThanOrEqual(usage.x)
    expect(await compact.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
  }

  const nav = isMobile(page) ? page.getByRole('navigation', { name: 'Sections' }) : page.getByRole('banner')
  await nav.getByRole('button', { name: 'Limits', exact: true }).click()
  const limitsPage = page.getByRole('region', { name: 'Limits', exact: true })
  await expect(limitsPage.getByRole('heading', { name: 'Limits', exact: true })).toBeVisible()
  const panel = limitsPage.getByRole('region', { name: 'Engine limits' })
  await expect(panel).toHaveAttribute('data-mode', 'page')
  const claudeCard = panel.getByRole('article', { name: 'Claude limits' })
  await expect(claudeCard.getByLabel('5h limit remaining')).toContainText(/(?:65|58)%/)
  await expect(claudeCard.getByLabel('7d limit remaining')).toContainText('28%')
  await expect(claudeCard.getByText(/Resets /).first()).toBeVisible()
  await expect(claudeCard.getByText('Stale', { exact: true }).first()).toBeVisible()
  await expect(claudeCard.getByRole('meter').first()).toBeVisible()
  const recheck = panel.getByRole('button', { name: 'Recheck', exact: true })
  const recheckBox = await recheck.boundingBox()
  if (!recheckBox) throw new Error('Expected Recheck button bounding box')
  if (isMobile(page)) expect(recheckBox.height).toBeGreaterThanOrEqual(36)
  await claudeCard.getByRole('button', { name: 'Check Claude' }).click()
  await expect(claudeCard.getByLabel('5h limit remaining')).toContainText('58%')
  const agyCard = panel.getByRole('article', { name: 'Antigravity limits' })
  await expect(agyCard.getByText('Antigravity limits temporarily unavailable')).toBeVisible()
  await expect(claudeCard.getByRole('button', { name: 'Check Claude' })).toBeVisible()
  expect(await limitsPage.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
  await page.screenshot({ path: `test-results/flat-limits-${isMobile(page) ? 'mobile' : 'desktop'}.png` })
})

test('recheck skips Claude and its Check button checks only Claude', async ({ page }) => {
  const engines: string[] = []
  await page.route('**/api/limits/*/refresh', async route => {
    engines.push(new URL(route.request().url()).pathname.split('/')[3] ?? '')
    await route.fulfill({ json: [] })
  })
  if (!isMobile(page)) {
    await page.goto('/')
    const compactButton = page
      .getByRole('region', { name: 'Engine limits' })
      .filter({ visible: true })
      .getByRole('button', { name: 'Recheck', exact: true })
    await compactButton.click()
    await expect.poll(() => engines.length).toBe(2)
    expect(engines.sort()).toEqual(['agy', 'codex'])
    engines.length = 0
    await page.getByRole('row', { name: 'Claude limits' }).filter({ visible: true }).getByRole('button', { name: 'Check Claude' }).click()
    await expect.poll(() => engines.length).toBe(1)
    expect(engines).toEqual(['claude'])
    engines.length = 0
  }
  await page.goto('/#/quota')
  const button = page
    .getByRole('region', { name: 'Engine limits' })
    .filter({ visible: true })
    .getByRole('button', { name: 'Recheck', exact: true })
  await button.click()
  await expect.poll(() => engines.length).toBe(2)
  expect(engines.sort()).toEqual(['agy', 'codex'])
  engines.length = 0
  await page.getByRole('article', { name: 'Claude limits' }).getByRole('button', { name: 'Check Claude' }).click()
  await expect.poll(() => engines.length).toBe(1)
  expect(engines).toEqual(['claude'])
})

test('limits color-code low quota, retain readings offline, and show refresh errors once', async ({ page }) => {
  await page.route('**/api/limits/*/refresh', route => route.fulfill({ status: 500, json: { error: 'Simulated refresh failure' } }))
  await page.goto('/#/quota')
  const panel = page.getByRole('region', { name: 'Engine limits' }).filter({ visible: true })
  await panel.getByRole('button', { name: 'Recheck', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Simulated refresh failure' })).toHaveCount(2)

  const now = new Date().toISOString()
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  snapshot.limits = [
    {
      engine: 'codex',
      checkedAt: now,
      error: null,
      busy: false,
      limits: [
        { name: '5h', usedPercent: 92, resetsAt: now, stale: false, observedAt: now },
        { name: 'week', usedPercent: 80, resetsAt: now, stale: true, observedAt: now },
      ],
    },
    {
      engine: 'claude',
      checkedAt: now,
      error: null,
      busy: false,
      limits: [{ name: '5h', usedPercent: 30, resetsAt: now, stale: false, observedAt: now }],
    },
  ]
  await page.addInitScript(initial => {
    class MockEvents extends EventTarget {
      constructor() {
        super()
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(initial) })))
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: MockEvents })
  }, snapshot)
  await page.reload()
  const mocked = page.getByRole('region', { name: 'Engine limits' }).filter({ visible: true })
  const low = mocked.getByRole('article', { name: 'Codex limits' }).getByLabel('5h limit remaining')
  const warn = mocked.getByRole('article', { name: 'Codex limits' }).getByLabel('7d limit remaining')
  const ok = mocked.getByRole('article', { name: 'Claude limits' }).getByLabel('5h limit remaining')
  await expect(low).toHaveText('8%')
  await expect(warn).toHaveText('20%')
  await expect(ok).toHaveText('70%')
  const lowColor = await low.evaluate(el => getComputedStyle(el).color)
  const warnColor = await warn.evaluate(el => getComputedStyle(el).color)
  const okColor = await ok.evaluate(el => getComputedStyle(el).color)
  expect(lowColor).not.toBe(okColor)
  expect(warnColor).not.toBe(okColor)
  expect(lowColor).not.toBe(warnColor)
})

test('settings save validates limits refresh, avoids mobile zoom, and lets theme toggle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/dark/)
  const nav = isMobile(page) ? page.getByRole('navigation', { name: 'Sections' }) : page.getByRole('banner')
  await nav.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('region', { name: 'Settings', exact: true })
  await expect(settings.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await expect(
    settings.getByText('Areas follow the ten main classes of the Dewey Decimal Classification. DDC is a trademark of OCLC.'),
  ).toBeVisible()

  await settings.getByRole('radio', { name: 'Light', exact: true }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await settings.getByRole('radio', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  const input = settings.getByRole('spinbutton', { name: 'Limits refresh minutes' })
  const save = settings.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  if (isMobile(page)) {
    const fontSize = await input.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(16)
  }

  await input.fill('1500')
  await expect(save).toBeDisabled()
  await expect(settings.getByRole('alert')).toContainText('0 to 1440')

  await input.fill('0')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(settings.getByText('Automatic refresh is off.')).toBeVisible()
  await expect(save).toBeDisabled()

  await input.fill('5')
  await save.click()
  await expect(settings.getByText(/every 5 minutes/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
