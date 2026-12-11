import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import type { TaskDetail, WorkerActivity, WorkerDetail } from '../src/contracts/api.js'

const REPO_ROOT = '/workspace/repositories/airport-departure-board-flight-simulator'
const COMPLETED_BRANCH = 'moxy/codex-dark-mode-appearance-settings-persistent-theme-75e9cabd'
const RUNNING_BRANCH = 'moxy/claude-departures-board-url-pagination-keyboard-focus-4f1ddaf3'
const LONG_PROMPT =
  'Audit the departures board pagination state and settings appearance controls across phone viewports, verify every interactive control meets touch target minimums, and run the full test suite before reporting back.'

async function expectMinHeight(locator: Locator, minHeight = 44) {
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  if (!box) throw new Error('Expected visible control bounding box')
  expect(box.height).toBeGreaterThanOrEqual(minHeight)
  return box
}

async function mockPhoneRoutes(page: Page) {
  const runningStart = new Date(Date.now() - 4 * 60_000).toISOString()
  const completedStart = '2026-11-26T17:00:00.000Z'
  const completedEnd = '2026-11-26T17:06:00.000Z'

  const completedTask: TaskDetail = {
    task: {
      id: 'dark-mode',
      title: 'Add system, light and dark appearance toggle in settings with persistent theme storage',
      repoRoot: REPO_ROOT,
      plan: 'Add an Appearance setting (System, Light, Dark), saved in localStorage, that sets a class on the html element.',
      testing: 'npm run dev, then localhost:5173.',
      status: 'completed',
      revision: '4f2a9c1e',
      howToTry: 'Refresh `localhost:5173/settings`, then set Appearance to Dark.',
      statusReason: null,
      replacedBy: null,
      waitingOn: null,
      createdAt: completedStart,
      updatedAt: completedEnd,
    },
    workers: [],
    merges: [],
    noteRefs: [],
    noteRefsNextOffset: null,
    projects: [],
    repoRoots: [REPO_ROOT],
  }

  const runningWorker: WorkerDetail = {
    worker: {
      id: 'claude-pagination',
      taskId: 'pagination',
      title: 'Implement departures board URL pagination state with keyboard focus preservation across reloads',
      why: 'Sample reason.',
      engine: 'claude',
      model: 'preview-opus',
      effort: 'high',
      folder: REPO_ROOT,
      cwd: REPO_ROOT,
      repo: { root: REPO_ROOT, branch: RUNNING_BRANCH, base: 'main', baseCommit: 'abc1234' },
      nativeSessionId: null,
      createdAt: runningStart,
      status: 'in_progress',
      turnCount: 1,
      turnStartedAt: runningStart,
    },
    turns: [
      {
        number: 1,
        input: LONG_PROMPT,
        sender: 'moxy',
        model: 'preview-opus',
        effort: 'high',
        status: 'in_progress',
        output: null,
        error: null,
        startedAt: runningStart,
        endedAt: null,
      },
    ],
  }

  const completedWorker: WorkerDetail = {
    worker: {
      id: 'codex-dark-mode',
      taskId: 'dark-mode',
      title: 'Build dark mode appearance toggle in settings and sync document root theme class across tabs',
      why: 'Sample reason.',
      engine: 'codex',
      model: 'gpt-5.5',
      effort: 'high',
      folder: REPO_ROOT,
      cwd: REPO_ROOT,
      repo: { root: REPO_ROOT, branch: COMPLETED_BRANCH, base: 'main', baseCommit: 'def5678' },
      nativeSessionId: null,
      createdAt: completedStart,
      status: 'completed',
      turnCount: 1,
      turnStartedAt: completedStart,
    },
    turns: [
      {
        number: 1,
        input: LONG_PROMPT,
        sender: 'moxy',
        model: 'gpt-5.5',
        effort: 'high',
        status: 'completed',
        output: 'Added an Appearance section to Settings. `npm test` passes.',
        error: null,
        startedAt: completedStart,
        endedAt: completedEnd,
      },
    ],
  }

  const activity: WorkerActivity = {
    step: { text: 'Run the pager tests', at: runningStart },
    changedFiles: ['web/src/components/settings.tsx', 'web/src/lib/theme.ts'],
    checkedAt: runningStart,
  }

  await page.route('**/api/tasks/dark-mode', route => route.fulfill({ json: completedTask }))
  await page.route('**/api/tasks/pagination', route =>
    route.fulfill({ json: { ...completedTask, task: { ...completedTask.task, id: 'pagination', title: 'Departures board pagination' } } }),
  )
  await page.route('**/api/workers/codex-dark-mode/changes', route => route.fulfill({ json: { diff: null, fetchedAt: completedEnd } }))
  await page.route('**/api/workers/claude-pagination', route => route.fulfill({ json: runningWorker }))
  await page.route('**/api/workers/claude-pagination/activity', route => route.fulfill({ json: activity }))
  await page.route('**/api/workers/codex-dark-mode', route => route.fulfill({ json: completedWorker }))
  await page.route('**/api/workers/codex-dark-mode/activity', route => route.fulfill({ json: activity }))
}

test('phone worker and task details show the task breadcrumb, 44px touch targets, branch tail, and aligned delivery card', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockPhoneRoutes(page)

  await page.goto('/#/workers/claude-pagination')
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details.getByText('In progress', { exact: true })).toBeVisible()
  await expectMinHeight(details.getByRole('button', { name: 'Open task: Departures board pagination', exact: true }))
  await expect(details.getByText('Now: Run the pager tests')).toBeVisible()
  const stop = details.getByRole('button', { name: 'Stop worker', exact: true })
  await expectMinHeight(stop)
  const composer = details.getByRole('textbox', { name: 'Message this worker' })
  await composer.fill('Next step')
  await expect(stop).toBeVisible()
  await expect(details.getByRole('button', { name: 'Send', exact: true })).toHaveCount(0)
  const stopped = page.waitForRequest(
    request => request.method() === 'POST' && request.url().endsWith('/api/workers/claude-pagination/stop'),
  )
  await page.route('**/api/workers/claude-pagination/stop', route => route.fulfill({ json: {} }))
  await stop.click()
  await stopped

  await page.goto('/#/workers/codex-dark-mode')
  const heading = details.getByRole('heading', { level: 2 })
  await expect(heading).toBeVisible()
  const headingLines = await heading.evaluate(node => {
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight)
    return node.getBoundingClientRect().height / lineHeight
  })
  expect(headingLines).toBeLessThanOrEqual(2.1)

  await expect(details.getByText('Completed', { exact: true })).toBeVisible()
  await expect(details.getByText('6 min', { exact: true })).toBeVisible()

  const openTask = details.getByRole('button', { name: /^Open task: Add system, light and dark/ })
  await expectMinHeight(openTask)
  await expect(details.getByText('Not merged', { exact: true })).toBeVisible()

  await details.getByRole('tab', { name: 'Files changed (2)' }).click()
  const branch = details.locator(`[title="${COMPLETED_BRANCH}"]`)
  await expect(branch).toBeVisible()
  const tail = branch.getByText('-75e9cabd', { exact: true })
  await expect(tail).toBeVisible()
  const tailBox = await tail.boundingBox()
  if (!tailBox) throw new Error('Expected branch tail bounding box')
  expect(tailBox.x).toBeGreaterThanOrEqual(0)
  expect(tailBox.x + tailBox.width).toBeLessThanOrEqual(390)
  await details.getByRole('tab', { name: 'Turns (1)' }).click()

  await expectMinHeight(details.getByRole('button', { name: 'Back', exact: true }))
  const switcher = details.getByRole('tablist', { name: 'Worker detail' })
  await expectMinHeight(switcher.getByRole('tab', { name: 'Turns (1)' }))
  await expectMinHeight(switcher.getByRole('tab', { name: 'Files changed (2)' }))
  await expectMinHeight(details.getByRole('button', { name: /^Turn 1/ }))
  await expectMinHeight(details.getByRole('button', { name: 'Copy response', exact: true }))
  await expectMinHeight(details.getByRole('button', { name: 'Full brief', exact: true }))
  await expectMinHeight(details.getByTestId('worker-message-box').getByRole('button', { name: 'Send', exact: true }))

  await openTask.click()
  await expect(page).toHaveURL(/#\/tasks\/dark-mode$/)
  const deliveryHeading = details.getByRole('heading', { name: 'How to try it', exact: true })
  const planHeading = details.getByRole('heading', { name: 'Testing', exact: true })
  await expect(deliveryHeading).toBeVisible()
  await expect(planHeading).toBeVisible()
  const deliveryBox = await deliveryHeading.boundingBox()
  const planBox = await planHeading.boundingBox()
  if (!deliveryBox || !planBox) throw new Error('Expected section heading bounding boxes')
  expect(Math.abs(deliveryBox.x - planBox.x)).toBeLessThanOrEqual(1)
})
