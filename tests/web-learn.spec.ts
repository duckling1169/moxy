import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?preview=learn')
  await page.getByRole('banner').getByRole('button', { name: 'Learn', exact: true }).click()
})

test('Learn uses composer hints and shared icon controls', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn preview' })
  expect(await pane.getByRole('button', { name: 'Send', exact: true }).evaluate(element => getComputedStyle(element).backgroundColor)).toBe(
    'rgb(74, 222, 128)',
  )
  await expect(pane.getByTestId('moxy-message')).toHaveCount(0)
  await expect(pane.getByText('Hi! What would you like to do?', { exact: true })).toHaveCount(0)
  await expect(pane.getByText(/Pick a topic on the map/)).toBeVisible()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveAttribute('placeholder', 'What do you want to learn about?')
  await expect(pane.getByRole('heading')).toHaveCount(0)
  const graph = pane.getByRole('region', { name: 'Topic graph' })
  const hub = graph.getByRole('button', { name: 'Python', exact: true })
  const leaf = graph.getByRole('button', { name: 'TCP', exact: true })
  const due = graph.getByRole('button', { name: 'Bayes’ theorem', exact: true })
  await expect(due.locator('[data-due-indicator]')).toBeVisible()
  await expect
    .poll(() =>
      hub.evaluate(element => {
        const hubW = element.querySelector('circle:last-of-type')?.getBoundingClientRect().width ?? 0
        const tcpW = element.closest('svg')?.querySelector('[data-node="tcp"] circle:last-of-type')?.getBoundingClientRect().width ?? 0
        return tcpW >= 6 && hubW / tcpW > 2
      }),
    )
    .toBe(true)
  await expect(hub.locator('text')).toBeVisible()
  await expect(leaf.locator('text')).toHaveCount(0)
  await page.screenshot({ path: `test-results/learn-home-${testInfo.project.name}.png` })
  const header = page.getByRole('banner')
  const controls = header.getByRole('group', { name: 'Layout controls' })
  const labels = await controls.getByRole('button').allTextContents()
  expect(labels.every(label => !label.trim())).toBe(true)
  const names = await controls.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
  expect(names).toEqual(
    testInfo.project.name === 'mobile' ? ['Hide map', 'Hide chat'] : ['Hide tasks', 'Hide map', 'Hide chat', 'Show details'],
  )
  if (testInfo.project.name === 'mobile') {
    const mapToggleBox = await controls.getByRole('button', { name: 'Hide map' }).boundingBox()
    expect(mapToggleBox?.width ?? 0).toBeGreaterThanOrEqual(36)
    expect(mapToggleBox?.height ?? 0).toBeGreaterThanOrEqual(36)
  }
  await expect(pane.getByRole('searchbox')).toBeHidden()
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  const search = pane.getByRole('searchbox')
  await expect(search).toBeFocused()
  if (testInfo.project.name === 'mobile') {
    const fontSize = await search.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(16)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await search.evaluate(element => getComputedStyle(element).transitionProperty)).toBe('none')
  await search.fill('zzzz-no-match')
  await expect(graph.getByText('No matching topics.')).toBeVisible()
  await pane.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect(search).toHaveValue('')
  await search.fill('Python')
  await search.press('Escape')
  await expect(search).toBeHidden()
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await expect(search).toHaveValue('Python')
  await search.fill('')
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await expect(search).toBeHidden()
  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  await expect(pane.getByRole('radio', { name: 'List', exact: true })).toBeChecked()
  await expect(pane.getByRole('list', { name: 'Topics' }).getByText('data analysis').first()).toBeVisible()
  await page.screenshot({ path: `test-results/learn-controls-${testInfo.project.name}.png` })
})

test('graph opens chats and preserves drafts', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn preview' })
  const graph = pane.getByRole('region', { name: 'Topic graph' })
  await expect(graph.locator('[data-node]')).toHaveCount(52)
  const python = graph.getByRole('button', { name: 'Python', exact: true })
  if (testInfo.project.name === 'mobile') await python.tap()
  else await python.click()
  await expect(pane.getByRole('heading', { name: 'Python', exact: true })).toBeVisible()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveAttribute('placeholder', 'Ask about Python…')
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('Keep this draft')
  await pane
    .getByTestId('message-box')
    .filter({ visible: true })
    .locator('input[type=file]')
    .setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  await pane.getByRole('button', { name: 'Back to home' }).click()
  await expect(pane.getByPlaceholder('What do you want to learn about?')).toBeVisible()
  await graph.getByRole('button', { name: 'Python', exact: true }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveValue('Keep this draft')
  await expect(pane.getByRole('button', { name: 'Remove draft.txt' })).toBeVisible()
  await page.screenshot({ path: 'test-results/learn-graph-' + test.info().project.name + '.png' })
})

test('list sorts A-Z and searches names and tags', async ({ page }) => {
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  const rows = pane.getByRole('list', { name: 'Topics' }).getByRole('button')
  const names = await rows.locator('[data-topic-name]').allTextContents()
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await pane.getByRole('searchbox').fill('data analysis')
  await expect(rows).toHaveCount(4)
  await pane.getByRole('searchbox').fill('Bayes')
  await rows.first().click()
  await expect(pane.getByRole('heading', { name: /^Bayes/ })).toBeVisible()
  await expect(pane.getByText('Review due', { exact: true })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  await expect(pane.getByRole('region', { name: /^Bayes/ })).toBeVisible()
  await pane.getByLabel('Prior probability').fill('10')
  await expect(pane.getByText('50%', { exact: true })).toBeVisible()
})

test('split drags without a dead zone and panes hide, restore and persist', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn preview' })
  const divider = pane.getByRole('separator', { name: 'Resize map' })
  const dragBy = async (deltaY: number) => {
    const b = await divider.boundingBox()
    if (!b) throw new Error('Expected divider bounding box')
    await divider.dispatchEvent('pointerdown', { pointerId: 1, button: 0, clientY: b.y, clientX: b.x })
    await divider.dispatchEvent('pointermove', { pointerId: 1, clientY: b.y + deltaY, clientX: b.x })
    await divider.dispatchEvent('pointerup', { pointerId: 1 })
    return b
  }
  const box = await dragBy(400)
  if (testInfo.project.name === 'mobile') expect(box.height).toBeGreaterThanOrEqual(36)
  const maxAllowed = Number(await divider.getAttribute('aria-valuemax'))
  expect(Number(await divider.getAttribute('aria-valuenow'))).toBe(maxAllowed)
  await dragBy(-60)
  expect(Number(await divider.getAttribute('aria-valuenow'))).toBeLessThan(maxAllowed)
  const resized = await divider.getAttribute('aria-valuenow')
  if (resized === null) throw new Error('Expected aria-valuenow after resize')
  await page.getByRole('banner').getByRole('button', { name: 'Hide chat' }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toBeHidden()
  const mapIcon = await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).innerHTML()
  const chatIcon = await page.getByRole('banner').getByRole('button', { name: 'Show chat' }).innerHTML()
  expect(mapIcon).not.toBe(chatIcon)
  await page.screenshot({ path: `test-results/learn-chat-hidden-${test.info().project.name}.png` })
  await page.reload()
  await page.getByRole('banner').getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Show chat' })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Show chat' }).click()
  await expect(divider).toHaveAttribute('aria-valuenow', resized)
  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  await expect(pane.getByRole('region', { name: 'Topic graph' })).toBeHidden()
  await page.screenshot({ path: `test-results/learn-map-hidden-${test.info().project.name}.png` })
  await page.getByRole('banner').getByRole('button', { name: 'Show map' }).click()
  await expect(pane.getByRole('region', { name: 'Topic graph' })).toBeVisible()
})

test('home creates topics locally from natural language', async ({ page }) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url().includes('/api/')) writes.push(request.url())
  })
  const pane = page.getByRole('region', { name: 'Learn preview' })
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('I want to learn Rust')
  await pane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(pane.getByText(/Added Rust under Programming/)).toBeVisible()
  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await pane.getByRole('searchbox').fill('Rust')
  await pane
    .getByRole('list', { name: 'Topics' })
    .getByRole('button', { name: /^Rust / })
    .click()
  await expect(pane.getByRole('heading', { name: 'Rust', exact: true })).toBeVisible()
  await pane.getByRole('button', { name: 'Back to home' }).click()
  await expect(pane.getByText(/Added Rust under Programming/)).toBeVisible()
  await pane.getByRole('radio', { name: 'Graph', exact: true }).click()
  await expect(pane.getByRole('region', { name: 'Topic graph' }).getByRole('button', { name: 'Rust', exact: true })).toBeVisible()
  expect(writes).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('graph search dims misses and mouse and touch gestures move the map', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn preview' })
  const graph = pane.getByRole('region', { name: 'Topic graph' })
  const svg = graph.locator(':scope > svg')
  const map = svg.locator(':scope > g')
  const python = graph.getByRole('button', { name: 'Python', exact: true })
  const math = graph.getByRole('button', { name: 'Math', exact: true })
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await pane.getByRole('searchbox').fill('python')
  await expect(python).toHaveAttribute('opacity', '1')
  await expect(math).toHaveAttribute('opacity', '0.14')
  await pane.getByRole('searchbox').fill('')
  const before = (await map.getAttribute('transform')) ?? ''
  await svg.dispatchEvent('wheel', { deltaY: -200, clientX: 200, clientY: 200 })
  await expect(map).not.toHaveAttribute('transform', before)
  const nodeBefore = (await python.getAttribute('transform')) ?? ''
  const pointerType = testInfo.project.name === 'mobile' ? 'touch' : 'mouse'
  await python.dispatchEvent('pointerdown', { pointerId: 1, pointerType, button: 0, clientX: 200, clientY: 200 })
  await svg.dispatchEvent('pointermove', { pointerId: 1, pointerType, clientX: 240, clientY: 220 })
  await svg.dispatchEvent('pointerup', { pointerId: 1, pointerType })
  await expect(python).not.toHaveAttribute('transform', nodeBefore)
  await expect(pane.getByPlaceholder('What do you want to learn about?')).toBeVisible()
  const zoomed = (await map.getAttribute('transform')) ?? ''
  await svg.dispatchEvent('pointerdown', { pointerId: 2, pointerType, button: 0, clientX: 100, clientY: 100 })
  await svg.dispatchEvent('pointermove', { pointerId: 2, pointerType, clientX: 130, clientY: 130 })
  await svg.dispatchEvent('pointerup', { pointerId: 2, pointerType })
  await expect(map).not.toHaveAttribute('transform', zoomed)
  await svg.dispatchEvent('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 })
  await svg.dispatchEvent('pointerdown', { pointerId: 4, pointerType: 'touch', button: 0, clientX: 200, clientY: 100 })
  const panned = (await map.getAttribute('transform')) ?? ''
  await svg.dispatchEvent('pointermove', { pointerId: 4, pointerType: 'touch', clientX: 250, clientY: 100 })
  await svg.dispatchEvent('pointerup', { pointerId: 3 })
  await svg.dispatchEvent('pointerup', { pointerId: 4 })
  await expect(map).not.toHaveAttribute('transform', panned)
})

test('Moxy home clears the previously selected details', async ({ page }, testInfo) => {
  await page.goto('/?preview=learn')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Tasks', exact: true }).click()
  await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
  await expect(page.getByRole('complementary', { name: 'Details' })).toBeVisible()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  if (testInfo.project.name === 'desktop') await expect(page.getByRole('button', { name: 'Show details' })).toBeDisabled()
  await page.getByRole('banner').getByRole('button', { name: 'Moxy', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Details' })).toHaveCount(0)
  await page.screenshot({ path: `test-results/home-${testInfo.project.name}.png` })
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Tasks', exact: true }).click()
    await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
    await page.getByRole('button', { name: 'Learn', exact: true }).click()
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Moxy', exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Details' })).toHaveCount(0)
  }
})

test('mobile conversation activates at newest messages and preserves manual history during updates', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  snapshot.conversation = Array.from({ length: 45 }, (_, index) => ({
    role: 'user',
    inboxId: index,
    source: `history-${index}`,
    text: `History message ${index}: enough conversation to overflow the phone.`,
    at: new Date().toISOString(),
    orchestratorTurnId: null,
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
      role: 'user',
      inboxId: index,
      source: `update-${index}`,
      text: `New message ${index} received during navigation.`,
      at: new Date().toISOString(),
      orchestratorTurnId: null,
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
