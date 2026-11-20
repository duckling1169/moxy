import { expect, test } from '@playwright/test'

test('top navigation opens Learn and returns home from settings and focus', async ({ page }, testInfo) => {
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'desktop') {
    const sidebar = page.getByLabel('Tasks and workers')
    await expect(sidebar.getByText('Working', { exact: true })).toBeVisible()
    await expect(sidebar.getByText('Reviewing', { exact: true })).toBeVisible()
    await expect(sidebar.getByText('Done', { exact: true })).toBeVisible()
    await expect(sidebar.getByText('Standalone workers', { exact: true })).toBeVisible()
    await expect(sidebar.getByRole('button', { name: /Perron/ })).toBeVisible()
    await expect(sidebar.getByText('Learn', { exact: true })).toHaveCount(0)
  }
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page
    .getByRole('button', { name: /Perron/ })
    .first()
    .click()
  if (testInfo.project.name === 'desktop') await page.getByRole('button', { name: 'Focus', exact: true }).click()
  await page.getByRole('button', { name: 'Moxy', exact: true }).first().click()
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Learn preview' })).toBeVisible()
})

test('Learn attachments stay local and Bayes visualization updates', async ({ page }) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' && /\/api\/(messages|uploads|leader\/settings)/.test(request.url())) writes.push(request.url())
  })
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page
    .getByRole('button', { name: /Understanding Bayes/ })
    .first()
    .click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await expect(pane.getByText(/8.3%/)).toBeVisible()
  await pane.getByLabel('Prior probability').fill('10')
  await expect(pane.getByText(/50%/).first()).toBeVisible()
  const composer = pane.getByTestId('message-box')
  await composer.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })
  await composer.getByRole('button', { name: 'Remove notes.txt' }).click()
  const dropped = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['test'], 'dropped.txt', { type: 'text/plain' }))
    return transfer
  })
  await composer.dispatchEvent('drop', { dataTransfer: dropped })
  await composer.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(pane.getByText('dropped.txt')).toBeVisible()
  expect(writes).toEqual([])
})

test('captures Learn at desktop and phone widths', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/?preview=learn')
    await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page
      .getByRole('button', { name: /Understanding Bayes/ })
      .first()
      .click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/learn-${width}.png` })
  }
})
