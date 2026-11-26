import { expect, test } from '@playwright/test'

import { sectionNavigation } from './viewport.js'

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
})

test('Learn list view sorts by Recent, Score, Breadth, Depth and combines status and kind filters', async ({ page }) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  await pane.getByRole('radio', { name: 'List', exact: true }).click()

  const list = pane.getByRole('list', { name: 'Topics' })
  const readNames = async () => {
    await expect(list).toBeVisible()
    return list.locator('[data-topic-name]').allTextContents()
  }

  const recentDesc = await readNames()
  expect(recentDesc.indexOf('SQL Indexes')).toBeLessThan(recentDesc.indexOf('HTTP'))
  expect(recentDesc.indexOf('HTTP')).toBeLessThan(recentDesc.indexOf('Graph Theory'))

  await pane.getByRole('button', { name: 'Sort order: High first', exact: true }).click()
  await expect(pane.getByRole('button', { name: 'Sort order: Low first', exact: true })).toBeVisible()
  const recentAsc = await readNames()
  expect(recentAsc.indexOf('Graph Theory')).toBeLessThan(recentAsc.indexOf('HTTP'))
  expect(recentAsc.indexOf('HTTP')).toBeLessThan(recentAsc.indexOf('SQL Indexes'))

  await pane.getByRole('button', { name: 'Sort order: Low first', exact: true }).click()
  await pane.getByRole('button', { name: 'Sort by Recent', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Score', exact: true }).click()
  await expect(pane.getByRole('button', { name: 'Sort by Score', exact: true })).toBeVisible()
  expect((await readNames())[0]).toBe('HTTP')

  await pane.getByRole('button', { name: 'Sort by Score', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Breadth', exact: true }).click()
  await expect(pane.getByRole('button', { name: 'Sort by Breadth', exact: true })).toBeVisible()
  const filters = pane.getByRole('group', { name: 'Filter topics' })
  await filters.getByRole('button', { name: 'Parents only', exact: true }).click()
  await expect(filters.getByRole('button', { name: 'Parents only', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect((await readNames())[0]).toBe('Computing & Information')

  await filters.getByRole('button', { name: 'Leaves only', exact: true }).click()
  await expect(filters.getByRole('button', { name: 'Parents only', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await filters.getByRole('button', { name: 'Proficient', exact: true }).click()
  await filters.getByRole('button', { name: 'Limited', exact: true }).click()
  const proficientAndLimited = await readNames()
  expect(proficientAndLimited).toContain('HTTP')
  expect(proficientAndLimited).toContain('SQL Indexes')
  expect(proficientAndLimited).not.toContain('Graph Theory')

  await pane.getByRole('button', { name: 'Sort by Breadth', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Depth', exact: true }).click()
  await expect(pane.getByRole('button', { name: 'Sort by Depth', exact: true })).toBeVisible()
  await pane.getByRole('button', { name: 'Sort order: High first', exact: true }).click()
  const depthAsc = await readNames()
  expect(depthAsc.indexOf('SQL Indexes')).toBeLessThan(depthAsc.indexOf('HTTP'))
})

test('Learn graph drag moves a topic dot and leaves it near the drop point after release', async ({ page }) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const map = pane.getByRole('region', { name: 'Topic map' })
  const dot = map.getByRole('button', { name: 'Science', exact: true }).locator('circle').first()
  await expect(dot).toBeVisible()

  const before = await dot.boundingBox()
  if (!before) throw new Error('Expected Science dot bounding box')
  const startX = before.x + before.width / 2
  const startY = before.y + before.height / 2
  const deltaX = 70
  const deltaY = -45

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(500)

  const after = await dot.boundingBox()
  if (!after) throw new Error('Expected Science dot bounding box after drag')
  const endX = after.x + after.width / 2
  const endY = after.y + after.height / 2
  const moved = Math.hypot(endX - startX, endY - startY)
  const driftFromDrop = Math.hypot(endX - (startX + deltaX), endY - (startY + deltaY))

  expect(moved).toBeGreaterThan(35)
  expect(driftFromDrop).toBeLessThan(35)
})
