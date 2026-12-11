import { expect, test } from '@playwright/test'
import { isMobile, sectionNavigation } from './viewport.js'

test('remote preview starts in Learn and keeps all actions local', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem('moxy:theme', 'light')
    localStorage.setItem('moxy:accent', 'rose')
  })
  const requests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url())
  })
  await page.goto('/preview/index.html')
  await expect(page.getByRole('region', { name: 'Learn', exact: true })).toBeVisible()
  await expect(page.getByLabel('Preview build')).toContainText('Preview')
  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  await page.reload()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Show map' })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Show map' }).click()
  await page.screenshot({ path: `test-results/sandbox-learn-${testInfo.project.name}.png` })
  await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
  await page.getByRole('textbox', { name: 'Message Moxy' }).fill('Only local')
  await page
    .getByTestId('message-box')
    .filter({ visible: true })
    .locator('input[type=file]')
    .setInputFiles({
      name: 'local.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('local'),
    })
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByTestId('user-message').getByText('Only local')).toBeVisible()
  await expect(page.getByRole('link', { name: /local.txt/ })).toHaveAttribute('href', /^blob:/)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Limits refresh minutes').fill('0')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Automatic refresh is off.')).toBeVisible()
  await page.getByRole('radio', { name: 'Light', exact: true }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('radio', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  const accents = page.getByRole('radiogroup', { name: 'Accent colour' })
  await expect(accents.getByRole('radio', { name: 'Green', exact: true })).toBeChecked()
  await accents.getByRole('radio', { name: 'Teal', exact: true }).click()
  expect(await page.evaluate(() => localStorage.getItem('moxy:accent'))).toBe('rose')
  expect(await page.evaluate(() => localStorage.getItem('moxy:preview:accent'))).toBe('teal')
  expect(await page.evaluate(() => localStorage.getItem('moxy:theme'))).toBe('light')
  await expect(page.getByText('Notifications are unavailable in Preview.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(0)
  if (isMobile(page)) await page.getByRole('button', { name: 'Tasks', exact: true }).click()
  else await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
  await page.getByRole('button', { name: /Sample feature/ }).click()
  await page
    .getByRole('button', { name: /Add keyboard reordering/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Stop worker', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unavailable in Preview')
  await expect(page.getByRole('tab', { name: 'Turns (4)' })).toHaveAttribute('aria-selected', 'true')
  expect(requests).toEqual([])
  await page.reload()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(accents.getByRole('radio', { name: 'Teal', exact: true })).toBeChecked()
  await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
  await expect(page.getByText('Only local', { exact: true })).toHaveCount(0)
  expect(requests).toEqual([])
})

test('preview assets and deep links are prefix safe with connection blocking CSP', async ({ page, request }) => {
  const response = await page.goto('/preview/index.html?preview=learn&task=sample-task')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeVisible()
  const assets = await page
    .locator('script[src],link[href]')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('src') ?? node.getAttribute('href') ?? ''))
  const origin = new URL(page.url()).origin
  for (const asset of assets) {
    const url = new URL(asset, origin)
    expect(url.origin).toBe(origin)
    expect(url.pathname).toMatch(/^\/preview\/assets\//)
    expect((await request.get(url.href)).status()).toBe(200)
  }
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')).toContain("connect-src 'none'")
  expect(
    await page.evaluate(async () => {
      try {
        await fetch('/api/state')
        return false
      } catch {
        return true
      }
    }),
  ).toBe(true)
})

test('Learn preview remains usable at short and tall phone sizes', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  await page.goto('/preview/index.html')
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  for (const size of [
    { width: 360, height: 640 },
    { width: 390, height: 852 },
    { width: 390, height: 946 },
  ]) {
    await page.setViewportSize(size)
    await expect(pane.getByRole('button', { name: 'Search topics', exact: true })).toBeVisible()
    await expect(pane.getByRole('button', { name: /Next-turn model:/ })).toBeInViewport()
    await expect
      .poll(() =>
        page
          .getByRole('navigation', { name: 'Sections' })
          .evaluate((element, height) => element.getBoundingClientRect().bottom <= height + 1, size.height),
      )
      .toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
    await page.screenshot({ path: `test-results/sandbox-learn-${size.width}-${size.height}.png` })
  }
  await pane.getByRole('region', { name: 'Topic map' }).getByRole('button', { name: "Bayes' theorem", exact: true }).click()
  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toBeVisible()
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('I predict the prior matters.')
  await pane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(pane.getByText('I predict the prior matters.', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/sandbox-learn-conversation.png' })
})
