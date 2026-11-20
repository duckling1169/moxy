import { expect, test } from '@playwright/test'

test('fresh recall withholds help until a learner attempt', async ({ page }) => {
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await pane.getByRole('button', { name: /Bayes.*Recall/ }).click()
  await expect(pane.getByText('Fresh recall')).toBeVisible()
  await expect(pane.getByRole('region', { name: 'Bayes probability example' })).toHaveCount(0)
  await expect(pane.getByRole('button', { name: 'Reference' })).toHaveCount(0)
  await expect(pane.getByRole('button', { name: 'Misconceptions' })).toHaveCount(0)
  await expect(pane.getByLabel('Concept frontier')).toHaveCount(0)
  await page.screenshot({ path: `test-results/recall-${test.info().project.name}.png` })
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('I think the prior matters.')
  await pane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(pane.getByText('Sample feedback')).toBeVisible()
  await expect(pane.getByRole('region', { name: 'Bayes probability example' })).toBeVisible()
  await expect(pane.getByRole('button', { name: 'Reference' })).toBeVisible()
})

test('Moxy home clears the previously selected inspector', async ({ page }, testInfo) => {
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Tasks', exact: true }).click()
  await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  if (testInfo.project.name === 'desktop') await expect(page.getByRole('button', { name: 'Show inspector' })).toBeDisabled()
  await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(0)
  await page.screenshot({ path: `test-results/home-${testInfo.project.name}.png` })
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Tasks', exact: true }).click()
    await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
    await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Moxy', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Inspector' })).toHaveCount(0)
  }
})

test('custom tracks with duplicate goals retain distinct context and topic', async ({ page }) => {
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  for (const background of ['First background', 'Second background']) {
    await pane.getByRole('button', { name: '+ New track' }).click()
    await pane.getByLabel('Goal', { exact: true }).fill('Learn pottery')
    await pane.getByLabel(/Background/).fill(background)
    await pane.getByLabel(/Source/).fill('Clay notes')
    await pane.getByRole('button', { name: 'Create track' }).click()
    await expect(pane.getByText(background)).toBeVisible()
    await pane.getByRole('textbox', { name: 'Message Learn' }).fill('I am unsure')
    await pane.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(pane.getByText('Sample feedback')).toBeVisible()
    await expect(pane.getByText(/transition matrix|Steady distribution/i)).toHaveCount(0)
    await pane.getByRole('button', { name: 'Back to tracks' }).click()
  }
  const tracks = pane.getByRole('button', { name: 'Learn pottery', exact: true })
  await expect(tracks).toHaveCount(2)
  await tracks.first().click()
  await expect(pane.getByText('First background')).toBeVisible()
  await expect(pane.getByText('Clay notes')).toBeVisible()
})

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
