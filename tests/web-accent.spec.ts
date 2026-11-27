import { expect, test } from '@playwright/test'

import { isMobile, sectionNavigation } from './viewport.js'

test('non-green accent keeps semantic score and objective colours and shares selected tint across controls', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#/learn/preview-http')

  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const chatPane = pane.getByRole('region', { name: 'Chat pane' })
  await expect(chatPane.getByRole('heading', { name: 'HTTP', exact: true })).toBeVisible()

  const openObjectives = async () => {
    const toggle = chatPane.getByRole('button', { name: /Objectives · 3 of 3 proficient/ })
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }

  await openObjectives()
  const proficientDot = chatPane.locator('[data-objective-state="proficient"] circle').first()
  await expect(proficientDot).toBeVisible()
  const greenDotFill = await proficientDot.evaluate(element => getComputedStyle(element).fill)

  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  const httpBar = pane.getByRole('meter', { name: 'HTTP score', exact: true }).locator('span')
  const indexesBar = pane.getByRole('meter', { name: 'SQL Indexes score', exact: true }).locator('span')
  await expect(httpBar).toBeVisible()
  await expect(indexesBar).toBeVisible()
  const greenScoreFill = await httpBar.evaluate(element => getComputedStyle(element).backgroundColor)
  const limitedScoreFill = await indexesBar.evaluate(element => getComputedStyle(element).backgroundColor)
  expect(greenScoreFill).not.toBe(limitedScoreFill)

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const accents = page.getByRole('radiogroup', { name: 'Accent colour' })
  await accents.getByRole('radio', { name: 'Violet', exact: true }).click()
  await expect(accents.getByRole('radio', { name: 'Violet', exact: true })).toBeChecked()

  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  await openObjectives()
  await expect(proficientDot).toBeVisible()
  expect(await proficientDot.evaluate(element => getComputedStyle(element).fill)).toBe(greenDotFill)

  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  await expect(httpBar).toBeVisible()
  expect(await httpBar.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(greenScoreFill)
  expect(await indexesBar.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(limitedScoreFill)

  const sendBg = await pane
    .getByRole('button', { name: 'Send', exact: true })
    .evaluate(element => getComputedStyle(element).backgroundColor)
  expect(greenScoreFill).not.toBe(sendBg)

  const selectedToggle = page.getByRole('banner').getByRole('button', { name: 'Hide map', exact: true })
  const selectedSegmented = pane.getByRole('radio', { name: 'List', exact: true })
  const unselectedSegmented = pane.getByRole('radio', { name: 'Map', exact: true })
  const activeTab = sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true })
  const selectedRow = pane.getByRole('list', { name: 'Topics' }).locator('button[aria-current="true"]')

  const toggleBg = await selectedToggle.evaluate(element => getComputedStyle(element).backgroundColor)
  const segmentedBg = await selectedSegmented.evaluate(element => getComputedStyle(element).backgroundColor)
  const unselectedBg = await unselectedSegmented.evaluate(element => getComputedStyle(element).backgroundColor)
  const activeTabBg = await activeTab.evaluate(element => getComputedStyle(element).backgroundColor)
  const selectedRowBg = await selectedRow.evaluate(element => getComputedStyle(element).backgroundColor)

  expect(segmentedBg).toBe(toggleBg)
  expect(activeTabBg).toBe(toggleBg)
  expect(selectedRowBg).toBe(toggleBg)
  expect(segmentedBg).not.toBe(unselectedBg)

  if (!isMobile(page)) {
    await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
    const coldStart = page.getByRole('button', { name: 'Profile cold start' })
    await expect(coldStart).toHaveCSS('box-shadow', 'none')
    await coldStart.click()
    await expect(coldStart).toHaveCSS('box-shadow', /0px 0px 0px 0px inset/)
    expect(await coldStart.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(toggleBg)
  }
})
