import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { isMobile, showTasks } from './viewport.js'

const SHOTS = 'test-results/task-page-preview'

async function open(page: Page, task: string) {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`/preview/index.html?task=${task}`)
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details.getByRole('heading', { level: 2 })).toBeVisible()
  return details
}

async function top(locator: Locator) {
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  if (!box) throw new Error('Expected a bounding box')
  return box.y
}

test.beforeEach(async ({ page }) => {
  if (isMobile(page)) await page.setViewportSize({ width: 390, height: 844 })
})

test('task page orders state, current worker, testing, timeline, then folded plan and notes', async ({ page }, testInfo) => {
  const details = await open(page, 'sample-task')
  await expect(details.getByLabel('Task state')).toContainText('Active')
  await expect(details.getByLabel('Task state')).toContainText('Working')
  await expect(details.getByRole('table')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/working-${isMobile(page) ? '390' : 'desktop'}.png` })
  const card = details.getByRole('button', { name: /Add keyboard reordering/ }).first()
  const positions = [
    await top(details.getByLabel('Task state')),
    await top(card),
    await top(details.getByRole('heading', { name: 'Testing', exact: true })),
    await top(details.getByRole('heading', { name: 'Timeline', exact: true })),
    await top(details.getByRole('button', { name: 'Plan', exact: true })),
    await top(details.getByRole('button', { name: 'Notes', exact: true })),
  ]
  expect(positions).toEqual([...positions].sort((a, b) => a - b))
  await expect(details.getByRole('heading', { name: 'Merges' })).toHaveCount(0)
  await expect(details.getByRole('table')).toBeVisible()
  await expect(details.getByText('Short sample')).toHaveCount(0)
  const plan = details.getByRole('button', { name: 'Plan', exact: true })
  await expect(plan).toHaveAttribute('aria-expanded', 'false')
  await plan.click()
  await expect(plan).toHaveAttribute('aria-expanded', 'true')
  await expect(details.getByRole('heading', { name: 'Goal' })).toBeVisible()
  await plan.click()

  const titles = await details
    .locator('button[title*=" · "]')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('title')?.split(' · ')[0] ?? ''))
  expect(titles.slice(1)).toEqual([
    'Add keyboard reordering and live announcements',
    'Sync the saved route order to the server',
    'Fix saved route row height on narrow screens',
    'Stabilise the reorder end-to-end test',
    'Restart: drag handle with touch support',
    'Drag handle and local ordering',
  ])
  const first = details.getByRole('button', { name: /Drag handle and local ordering/ })
  await expect(first.getByText('Merged')).toHaveCount(2)
  await expect(first).toContainText('5e56498')
  await expect(details.getByText('Merged')).toHaveCount(4)
  await details.getByRole('button', { name: 'Notes', exact: true }).click()
  await expect(details.getByRole('heading', { name: 'Decisions' })).toBeVisible()
  expect(testInfo.project.name).toBeTruthy()
})

test('long Testing text is capped with Show more, and short Testing has no toggle', async ({ page }) => {
  const details = await open(page, 'sample-task')
  const testing = details.getByRole('heading', { name: 'Testing', exact: true }).locator('xpath=..')
  const more = testing.getByRole('button', { name: 'Show more', exact: true })
  await expect(more).toBeVisible()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  const collapsed = (await testing.boundingBox())?.height ?? 0
  expect(collapsed).toBeLessThan(220)
  expect(await details.getByRole('heading', { name: 'Timeline', exact: true }).boundingBox()).not.toBeNull()
  await more.click()
  const less = testing.getByRole('button', { name: 'Show less', exact: true })
  await expect(less).toHaveAttribute('aria-expanded', 'true')
  expect((await testing.boundingBox())?.height ?? 0).toBeGreaterThan(collapsed + 100)
  await less.click()
  await expect(more).toBeVisible()

  const short = await open(page, 'sample-review')
  await expect(short.getByText('Run the unit tests.')).toBeVisible()
  await expect(short.getByRole('button', { name: /Show (more|less)/ })).toHaveCount(0)
})

test('Needs you shows what it waits on, and only on tasks that have it', async ({ page }) => {
  const review = await open(page, 'sample-review')
  await expect(review.getByLabel('Task state')).toContainText('Waiting on: Your OK on the new onboarding copy')
  const failed = await open(page, 'sample-failed')
  await expect(failed.getByLabel('Task state')).toContainText('Needs you')
  await expect(failed.getByLabel('Task state')).toContainText('Waiting on: Which date format to show')
  const paused = await open(page, 'sample-paused')
  await expect(paused.getByLabel('Task state')).not.toContainText('Needs you')
  await expect(paused.getByText('Waiting on:')).toHaveCount(0)
})

test('task page shows derived badges for each state', async ({ page }) => {
  const expected: Record<string, [string, string[]]> = {
    'sample-review': ['Active', ['Needs you']],
    'sample-failed': ['Active', ['Needs you', 'Worker failed']],
    'sample-paused': ['Active', ['Paused (limits)']],
    'sample-hold': ['On hold', []],
    'sample-done': ['Done', []],
    'sample-dropped': ['Dropped', []],
  }
  for (const [task, [state, badges]] of Object.entries(expected)) {
    const details = await open(page, task)
    const line = details.getByLabel('Task state')
    await expect(line).toContainText(state)
    for (const badge of ['Working', 'Needs you', 'Paused (limits)', 'Worker failed'])
      await expect(line.getByText(badge, { exact: true })).toHaveCount(badges.includes(badge) ? 1 : 0)
    if (task === 'sample-review') await page.screenshot({ path: `${SHOTS}/needs-you-${isMobile(page) ? '390' : 'desktop'}.png` })
  }
})

test('task list outlines Needs you in yellow and lets red win', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/preview/index.html')
  if (isMobile(page)) await showTasks(page)
  else await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
  const list = page.getByRole('navigation', { name: 'Tasks' })
  await expect(list.getByRole('button', { name: /Sample review/ })).toHaveClass(/inset-ring-warning/)
  const failed = list.getByRole('button', { name: /Sample fix/ })
  await expect(failed).toHaveClass(/inset-ring-destructive/)
  await expect(failed).not.toHaveClass(/inset-ring-warning/)
  await expect(list.getByRole('button', { name: /Sample feature/ })).not.toHaveClass(/inset-ring-(warning|destructive)/)
  await expect(list.getByRole('button', { name: /Sample refactor/ })).not.toHaveClass(/inset-ring-(warning|destructive)/)
  await expect(list.getByText('On hold', { exact: true })).toBeVisible()
  await expect(list.getByText('Done', { exact: true })).toBeVisible()
  await expect(list.getByText('Dropped', { exact: true })).toBeVisible()
  await expect(list.getByText('Working')).toHaveCount(0)
  const done = list.getByRole('button', { name: /Sample polish/ })
  await expect(done).toBeVisible()
  await done.scrollIntoViewIfNeeded()
  await expect(done).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: `${SHOTS}/task-list-${isMobile(page) ? '390' : 'desktop'}.png` })
})
