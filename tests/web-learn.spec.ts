import { expect, test } from '@playwright/test'

test('Learn preview is isolated and supports practice', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.getByText('Learn preview')).toHaveCount(0)
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await page.getByRole('button', { name: /Perron/ }).click()
  await expect(page.getByText('Understand when repeated transitions converge')).toBeVisible()
  await page.getByRole('button', { name: /Steady distribution/ }).click()
  await expect(page.getByText('Evidence', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Your response' }).fill("I don't know")
  await page.getByRole('button', { name: 'Send response' }).click()
  await expect(page.getByText(/Start with one step/)).toBeVisible()
  if (testInfo.project.name === 'desktop') {
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Exit focus' })).toBeVisible()
    await page.getByRole('button', { name: 'Exit focus' }).click()
  } else {
    await page.getByRole('button', { name: 'Back to tracks' }).click()
    await expect(page.getByRole('region', { name: 'Learn preview' }).getByText('Due review')).toBeVisible()
  }
})

test('captures Learn at desktop and phone widths', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop')
  for (const width of [1280, 390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/?preview=learn')
    if (width < 768) await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page.getByRole('button', { name: /Perron/ }).click()
    await expect(page.getByText('Understand when repeated transitions converge')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/learn-${width}.png` })
  }
})
