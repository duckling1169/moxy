import { expect, test } from '@playwright/test'

import type { WorkerActivity, WorkerChanges, WorkerDetail } from '../src/contracts/api.js'
import { isMobile, showTasks } from './viewport.js'

test('composer keeps its pill on one line and uses panel corners for multiline drafts', async ({ page }) => {
  await page.goto('/')
  const composer = page.getByTestId('message-box')
  const input = composer.getByRole('textbox')
  await input.fill('One line')
  const radius = () => composer.evaluate(element => parseFloat(getComputedStyle(element).borderTopLeftRadius))
  await expect.poll(radius).toBe(25)
  await input.fill('One\nTwo\nThree\nFour')
  await expect(composer).toHaveCSS('border-top-left-radius', '25px')
  await input.fill('A word '.repeat(100))
  await expect(composer).toHaveCSS('border-top-left-radius', '25px')
  await input.fill('One line again')
  await expect.poll(radius).toBe(25)
})

test('main and worker composers share textarea parity and switch Stop to Send while drafting', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status').filter({ has: page.getByText(/^Moxy is working · /) })).toHaveCount(0, { timeout: 20_000 })

  const mainBox = page.getByRole('textbox', { name: 'Message Moxy' })
  await mainBox.fill(`Long task ${Date.now()}`)
  await mainBox.press('Enter')
  const stopButton = page.getByRole('button', { name: 'Stop Moxy', exact: true })
  await expect(stopButton).toBeVisible()

  await mainBox.fill('Drafting while running')
  await expect(stopButton).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Queue message', exact: true })).toBeVisible()
  await mainBox.fill('')
  await expect(stopButton).toBeVisible()
  await stopButton.click()
  await expect(page.getByRole('status').filter({ has: page.getByText(/^Moxy is working · /) })).toHaveCount(0)

  await showTasks(page)
  await page.getByRole('button', { name: 'Profile cold start' }).click()
  const details = page.getByRole('complementary', { name: 'Details' })
  const workerInput = details.getByRole('textbox', { name: 'Message this worker' })
  await expect(workerInput).toBeVisible()
  expect(await workerInput.evaluate(element => element.tagName)).toBe('TEXTAREA')
  if (isMobile(page)) {
    const fontSize = await workerInput.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(16)
  }
  await workerInput.focus()
  await workerInput.pressSequentially('Line one')
  await page.keyboard.press('Shift+Enter')
  await workerInput.pressSequentially('Line two')
  await expect(workerInput).toHaveValue('Line one\nLine two')
})

test('worker inspector collapses long prompts, labels Prompt/You/Response, and uses underline tabs with counts', async ({ page }) => {
  const longPrompt =
    'Please audit the entire rendering pipeline, review every component across desktop and mobile viewports, document all spacing inconsistencies, and provide a prioritized list of actionable fixes with concrete file and line references for each issue.'
  const at = '2026-11-21T18:00:00.000Z'
  const detail: WorkerDetail = {
    worker: {
      id: 'codex-dark-mode',
      taskId: 'dark-mode',
      title: 'Dark mode toggle',
      why: 'Sample reason.',
      engine: 'codex',
      model: 'gpt-5.5',
      effort: 'high',
      folder: '/repo/airport-sim',
      cwd: '/repo/airport-sim-worktrees/dark-mode',
      repo: { root: '/repo/airport-sim', branch: 'moxy/codex-dark-mode-1234', base: 'main', baseCommit: 'abc1234' },
      nativeSessionId: null,
      createdAt: at,
      status: 'completed',
      turnCount: 2,
      turnStartedAt: at,
    },
    turns: [
      {
        number: 1,
        input: longPrompt,
        sender: 'moxy',
        model: 'gpt-5.5',
        effort: 'high',
        status: 'completed',
        output: 'Implemented the dark mode toggle.\n\n```ts\nexport const dark = true\n```',
        error: null,
        startedAt: at,
        endedAt: at,
      },
      {
        number: 2,
        diagnostics: { stopReason: 'end_turn', toolSteps: [], toolStepCount: 0, warnings: ['warning: Retried the operation'] },
        input: 'Also sync the `theme-color` meta tag and keep it **short**.',
        sender: 'user',
        model: 'gpt-5.5',
        effort: 'high',
        status: 'completed',
        output: 'Updated `theme-color` whenever the theme changes.',
        error: null,
        startedAt: at,
        endedAt: at,
      },
    ],
  }
  const activity: WorkerActivity = { step: null, changedFiles: ['web/src/lib/theme.ts'], checkedAt: at }
  const changes: WorkerChanges = {
    fetchedAt: at,
    diff: {
      files: [{ path: 'web/src/lib/theme.ts', status: 'modified', added: 2, removed: 1, binary: false, skipped: null }],
      patch: [
        'diff --git a/web/src/lib/theme.ts b/web/src/lib/theme.ts',
        'index 111..222 100644',
        '--- a/web/src/lib/theme.ts',
        '+++ b/web/src/lib/theme.ts',
        '@@ -1,2 +1,3 @@',
        '-old',
        '+new',
        '+meta',
      ].join('\n'),
      truncated: false,
    },
  }

  await page.route('**/api/workers/codex-dark-mode', route => route.fulfill({ json: detail }))
  await page.route('**/api/workers/codex-dark-mode/activity', route => route.fulfill({ json: activity }))
  await page.route('**/api/workers/codex-dark-mode/changes', route => route.fulfill({ json: changes }))

  await page.goto('/#/workers/codex-dark-mode')
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details.getByRole('heading', { name: 'Dark mode toggle' })).toBeVisible()
  await expect(details.getByText('Moxy asked')).toHaveCount(0)
  await expect(details.getByText('Worker said')).toHaveCount(0)

  const turn2 = details.getByTestId('worker-turn-2')
  await expect(turn2.getByText('You', { exact: true })).toBeVisible()
  await expect(turn2.locator('strong', { hasText: 'short' })).toBeVisible()
  await expect(turn2.getByText('Stop reason: end_turn')).toBeVisible()
  await expect(turn2.getByText('warning: Retried the operation')).toBeVisible()
  await expect(turn2.getByText('Response', { exact: true })).toBeVisible()
  await expect(turn2.getByRole('button', { name: 'Copy response' })).toBeVisible()

  const turn1 = details.getByTestId('worker-turn-1')
  await expect(turn1.getByText('Prompt', { exact: true })).toHaveCount(0)
  await turn1.getByRole('button', { name: /^Turn 1/ }).click()
  await expect(turn1.getByText('Prompt', { exact: true })).toBeVisible()
  await expect(turn1.getByText('Sample reason.')).toBeVisible()
  const expand = turn1.getByRole('button', { name: 'Full brief' })
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  await expand.click()
  await expect(turn1.getByText(longPrompt)).toBeVisible()
  await expect(turn1.getByRole('button', { name: 'Show less' }).first()).toHaveAttribute('aria-expanded', 'true')
  await expect(turn1.getByRole('button', { name: 'Copy code' })).toBeVisible()

  const switcher = details.getByRole('tablist', { name: 'Worker detail' })
  await expect(switcher.getByRole('tab', { name: 'Turns (2)' })).toHaveAttribute('aria-selected', 'true')
  await switcher.getByRole('tab', { name: 'Files changed (1)' }).click()
  await expect(details.getByText('moxy/codex-dark-mode-1234')).toBeVisible()
  await expect(details.getByText('theme.ts').first()).toBeVisible()
  await expect(details.getByRole('button', { name: 'Refresh' })).toBeVisible()
})

test('desktop pane clamping protects minimums and mobile Tasks uses hash history', async ({ page }) => {
  if (isMobile(page)) {
    await page.goto('/')
    await page.getByRole('button', { name: 'Tasks', exact: true }).click()
    await expect(page).toHaveURL(/#\/tasks$/)
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
    return
  }

  await page.setViewportSize({ width: 900, height: 800 })
  await page.goto('/#/tasks/pagination')
  const tasks = page.getByRole('complementary', { name: 'Tasks and workers' })
  const details = page.getByRole('complementary', { name: 'Details' })
  const main = page.getByRole('main')
  await expect(tasks).toBeVisible()
  await expect(details).toBeVisible()

  const widths = async () => ({
    tasks: (await tasks.boundingBox())?.width ?? 0,
    main: (await main.boundingBox())?.width ?? 0,
    details: (await details.boundingBox())?.width ?? 0,
  })
  const initial = await widths()
  expect(initial.tasks).toBeGreaterThanOrEqual(200)
  expect(initial.details).toBeGreaterThanOrEqual(320)
  expect(initial.main).toBeGreaterThanOrEqual(320)

  const separator = page.getByRole('separator', { name: 'Resize details' })
  const maxAllowed = Number(await separator.getAttribute('aria-valuemax'))
  await separator.focus()
  for (let step = 0; step < 10; step++) await separator.press('ArrowLeft')
  expect(Number(await separator.getAttribute('aria-valuenow'))).toBe(maxAllowed)
  const afterDrag = await widths()
  expect(afterDrag.main).toBeGreaterThanOrEqual(320)

  await page.setViewportSize({ width: 800, height: 800 })
  await expect(tasks).toBeHidden()
  await expect(details).toBeVisible()
  expect((await main.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(320)

  const header = page.getByRole('banner')
  await header.getByRole('button', { name: 'Limits', exact: true }).click()
  await expect(page).toHaveURL(/#\/quota$/)
  await header.getByRole('button', { name: 'Limits', exact: true }).click()
  await expect(page).toHaveURL(/#\/tasks\/pagination$/)
})

test('an earlier failed turn shows its error, and the latest failed turn keeps it behind Error details', async ({ page }) => {
  const at = '2026-11-21T18:00:00.000Z'
  const turn = (number: number, status: 'failed' | 'completed', error: string | null) => ({
    number,
    input: `Try ${number}`,
    sender: 'moxy' as const,
    model: 'gpt-5.5',
    effort: 'high',
    status,
    output: status === 'completed' ? 'Done.' : null,
    error,
    startedAt: at,
    endedAt: at,
  })
  const detail: WorkerDetail = {
    worker: {
      id: 'failing',
      taskId: null,
      title: 'Failing worker',
      why: 'Sample reason.',
      engine: 'codex',
      model: 'gpt-5.5',
      effort: 'high',
      folder: '/repo',
      cwd: '/repo',
      repo: null,
      nativeSessionId: null,
      createdAt: at,
      status: 'failed',
      turnCount: 2,
      turnStartedAt: at,
    },
    turns: [turn(1, 'failed', 'Old failure: disk full'), turn(2, 'failed', 'Latest failure: timeout')],
  }
  await page.route('**/api/workers/failing', route => route.fulfill({ json: detail }))
  await page.route('**/api/workers/failing/activity', route => route.fulfill({ json: { step: null, changedFiles: [], checkedAt: at } }))
  await page.goto('/#/workers/failing')
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details.getByText('Failed: Latest failure: timeout')).toBeVisible()
  await expect(details.getByText('Latest failure: timeout', { exact: true })).toHaveCount(0)
  await details.getByRole('button', { name: 'Error details' }).click()
  await expect(details.getByText('Latest failure: timeout', { exact: true })).toBeVisible()
  await details.getByRole('button', { name: /^Turn 1/ }).click()
  await expect(details.getByText('Old failure: disk full', { exact: true })).toBeVisible()
})
