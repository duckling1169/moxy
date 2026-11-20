import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

test('map location and learning sessions survive navigating between tracks', async ({ page }) => {
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await pane.getByRole('region', { name: 'Topic map' }).getByRole('button', { name: 'Probability', exact: true }).click()
  await pane.getByRole('button', { name: '+ New track', exact: true }).click()
  await expect(pane.getByLabel('Parent topic')).toHaveValue('probability')
  await pane.getByLabel('Goal', { exact: true }).fill('Independent events')
  await pane.getByRole('button', { name: 'Create track' }).click()
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('My first attempt')
  await pane.getByRole('button', { name: 'Send', exact: true }).click()
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('Unsent reasoning')
  await pane
    .getByTestId('message-box')
    .locator('input[type=file]')
    .setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  await pane.getByRole('button', { name: 'Back to tracks' }).click()
  const details = pane.getByRole('region', { name: 'Topic details' })
  await expect(details.getByRole('heading', { name: 'Probability', exact: true })).toBeVisible()
  await details.getByRole('button', { name: 'Independent events', exact: true }).click()
  await expect(details.getByRole('navigation', { name: 'Topic breadcrumbs' })).toContainText('Probability')
  await details.getByRole('button', { name: 'Open learning conversation' }).click()
  await expect(pane.getByText('My first attempt', { exact: true })).toBeVisible()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveValue('Unsent reasoning')
  await expect(pane.getByRole('button', { name: 'Remove draft.txt' })).toBeVisible()
  await pane.getByRole('button', { name: 'Back to tracks' }).click()
  await pane.getByRole('button', { name: /Understanding Bayes/ }).click()
  await pane.getByRole('button', { name: 'Back to tracks' }).click()
  await details.getByRole('button', { name: 'Open learning conversation' }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveValue('Unsent reasoning')
})

test('topic map navigates a connected hierarchy', async ({ page }) => {
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await expect(pane.getByRole('region', { name: 'Topic map' })).toBeVisible()
  await pane.getByRole('button', { name: 'Probability', exact: true }).first().click()
  await expect(pane.getByRole('heading', { name: 'Probability', exact: true })).toBeVisible()
  await expect(pane.getByText('Conditional probability', { exact: true }).first()).toBeVisible()
})

test('topic branches, cross-links and outline share selection without duplicate links', async ({ page }) => {
  await page.goto('/?preview=learn')
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  const pane = page.getByRole('region', { name: 'Learn preview' })
  const details = pane.getByRole('region', { name: 'Topic details' })
  await pane.getByRole('region', { name: 'Topic map' }).getByRole('button', { name: 'Probability', exact: true }).click()
  await details.getByRole('button', { name: 'Conditional probability', exact: true }).click()
  await details.getByRole('button', { name: 'Bayes’ rule', exact: true }).click()
  await expect(details.getByRole('navigation', { name: 'Topic breadcrumbs' })).toContainText('Math / Probability / Conditional probability')
  await expect(details.getByLabel('Related topic').getByRole('option', { name: 'Bayes’ rule', exact: true })).toHaveCount(0)
  await expect(details.getByLabel('Related topic').getByRole('option', { name: 'Distributions', exact: true })).toHaveCount(0)
  await details.getByLabel('Related topic').selectOption({ label: 'Vectors' })
  await details.getByRole('button', { name: 'Link', exact: true }).click()
  await expect(details.getByLabel('Related topic').getByRole('option', { name: 'Vectors', exact: true })).toHaveCount(0)
  await details.getByRole('button', { name: 'Vectors', exact: true }).click()
  await details.getByRole('button', { name: 'Bayes’ rule', exact: true }).click()
  for (let index = 0; index < 2; index++) {
    await details.getByLabel('New subtopic').fill('Evidence')
    await details.getByRole('button', { name: 'Add', exact: true }).click()
  }
  await expect(details.getByRole('button', { name: 'Evidence', exact: true })).toHaveCount(2)
  await details.getByRole('button', { name: 'Evidence', exact: true }).last().click()
  await details.getByLabel('New subtopic').fill('Only second child')
  await details.getByRole('button', { name: 'Add', exact: true }).click()
  await pane.getByRole('button', { name: 'Outline', exact: true }).click()
  const outline = pane.getByRole('region', { name: 'Topic outline' })
  await expect(outline.getByRole('button', { name: 'Collapse Bayes’ rule', exact: true })).toBeVisible()
  await outline.getByRole('button', { name: 'Evidence', exact: true }).first().click()
  await expect(details.getByRole('button', { name: 'Only second child', exact: true })).toHaveCount(0)
  await outline.getByRole('button', { name: 'Evidence', exact: true }).last().click()
  await expect(details.getByRole('button', { name: 'Only second child', exact: true })).toBeVisible()
  await pane.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(
    pane.getByRole('region', { name: 'Topic map' }).getByRole('button', { name: 'Only second child', exact: true }),
  ).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(details.getByRole('heading', { name: 'Evidence', exact: true })).toBeVisible()
  await pane.getByRole('button', { name: 'Outline', exact: true }).click()
  await expect(outline.getByRole('button', { name: 'Collapse Bayes’ rule', exact: true })).toBeVisible()
})

test('mobile conversation activates at newest messages and preserves manual history during updates', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  snapshot.conversation = Array.from({ length: 45 }, (_, index) => ({
    type: 'user',
    inboxId: index,
    source: `history-${index}`,
    text: `History message ${index}: enough conversation to overflow the phone.`,
    at: new Date().toISOString(),
    leaderTurnId: null,
  }))
  await page.addInitScript(initial => {
    class PreviewEvents extends EventTarget {
      constructor() {
        super()
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(initial) })))
        window.addEventListener('preview-state', event =>
          this.dispatchEvent(new MessageEvent('state', { data: (event as CustomEvent<string>).detail })),
        )
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: PreviewEvents })
  }, snapshot)
  await page.goto('/?preview=learn')
  const scroller = page.getByRole('main').locator('.overflow-auto').first()
  const bottom = async () => {
    await expect.poll(() => scroller.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThan(40)
    await expect(scroller.getByTestId('user-message').last()).toBeInViewport()
  }
  const update = async () => {
    snapshot.revision++
    const index = snapshot.conversation.length
    snapshot.conversation.push({
      type: 'user',
      inboxId: index,
      source: `update-${index}`,
      text: `New message ${index} received during navigation.`,
      at: new Date().toISOString(),
      leaderTurnId: null,
    })
    await page.evaluate(state => window.dispatchEvent(new CustomEvent('preview-state', { detail: JSON.stringify(state) })), snapshot)
  }
  await bottom()
  await expect.poll(() => scroller.evaluate(element => element.scrollHeight > element.clientHeight * 2)).toBe(true)
  await scroller.evaluate(element => {
    element.scrollTop = 0
  })
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBe(0)
  await update()
  await expect(scroller.getByText(/History message 0:/)).toBeInViewport()
  expect(await scroller.evaluate(element => element.scrollTop)).toBe(0)
  for (const destination of ['Learn', 'Settings', 'Tasks']) {
    const navigation = destination === 'Learn' ? page.getByRole('banner') : page.getByRole('navigation', { name: 'Sections' })
    await navigation.getByRole('button', { name: destination, exact: true }).click()
    await update()
    await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
    await bottom()
    await scroller.evaluate(element => {
      element.scrollTop = 0
    })
    await navigation.getByRole('button', { name: destination, exact: true }).click()
    await update()
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Moxy', exact: true }).click()
    await bottom()
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Moxy', exact: true }).click()
  await bottom()
  await page.screenshot({ path: 'test-results/chat-newest-390.png' })
})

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
    await expect(pane.getByRole('region', { name: 'Learning conversation' }).getByText('Sample feedback')).toBeVisible()
    await expect(pane.getByText(/transition matrix|Steady distribution/i).filter({ visible: true })).toHaveCount(0)
    await pane.getByRole('button', { name: 'Back to tracks' }).click()
  }
  const tracks = pane.getByRole('group', { name: 'Active learning tracks' }).getByRole('button', { name: 'Learn pottery', exact: true })
  await expect(tracks).toHaveCount(2)
  await tracks.first().click()
  await expect(pane.getByRole('region', { name: 'Learning conversation' }).getByText('First background')).toBeVisible()
  await expect(pane.getByRole('region', { name: 'Learning conversation' }).getByText('Clay notes')).toBeVisible()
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
    await page.screenshot({ path: `test-results/map-${width}.png` })
    const pane = page.getByRole('region', { name: 'Learn preview' })
    await pane.getByRole('button', { name: 'Outline', exact: true }).click()
    await pane.getByRole('region', { name: 'Topic outline' }).getByRole('button', { name: 'Probability', exact: true }).click()
    await page.screenshot({ path: `test-results/outline-${width}.png` })
    await pane.getByRole('region', { name: 'Topic details' }).getByRole('button', { name: 'Conditional probability', exact: true }).click()
    await pane.getByRole('region', { name: 'Topic details' }).getByRole('button', { name: 'Bayes’ rule', exact: true }).click()
    await pane.getByRole('region', { name: 'Topic details' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: `test-results/topic-details-${width}.png` })
    await page
      .getByRole('button', { name: /Understanding Bayes/ })
      .first()
      .click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `test-results/learn-${width}.png` })
  }
})
