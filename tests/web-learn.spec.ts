import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { LEARN_AREAS } from '../src/contracts/learn.js'
import { sectionNavigation } from './viewport.js'

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
})

test('Learn journey: 10 Areas, starter chips, topic creation via MCP, objectives, score updates, and URL reload', async ({
  page,
}, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const map = pane.getByRole('region', { name: 'Topic map' })
  await expect(page).toHaveURL(/#\/learn$/)
  await expect(sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true })).toHaveAttribute('aria-current', 'page')
  if (testInfo.project.name === 'mobile') {
    await expect(sectionNavigation(page).getByRole('button')).toHaveText(['Tasks', 'Limits', 'Moxy', 'Learn', 'Settings'])
    await expect(page.getByRole('banner').getByRole('button', { name: 'Learn', exact: true })).toHaveCount(0)
  }

  for (const area of LEARN_AREAS) {
    await expect(map.getByRole('button', { name: area.title, exact: true })).toBeVisible()
  }

  const composer = pane.getByRole('textbox', { name: 'Message Learn' })
  await expect(composer).toHaveAttribute('placeholder', 'What do you want to learn about?')

  const starters = pane.getByRole('group', { name: 'Starter prompts' })
  if (await starters.isVisible()) {
    await starters.getByRole('button', { name: 'I want to learn machine learning', exact: true }).click()
    await expect(composer).toHaveValue('I want to learn machine learning')
  }

  const runId = randomUUID().slice(0, 6)
  const topicTitle = testInfo.project.name === 'mobile' ? `Compilers ${runId}` : `Rust ${runId}`
  const prereqTitle = `${topicTitle} Foundations`
  await composer.fill(`I want to learn ${topicTitle}`)
  await pane.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(pane.getByText(new RegExp(`Added ${topicTitle} under Computing & Information`))).toBeVisible({ timeout: 15_000 })
  await expect(pane.getByText(/computing-information/)).toHaveCount(0)
  const topicButton = map.getByRole('button', { name: topicTitle, exact: true })
  await expect(topicButton).toBeVisible()
  await expect(map.getByRole('button', { name: prereqTitle, exact: true })).toBeVisible()

  const labelOverlap = await map.evaluate(container => {
    const labels = [...container.querySelectorAll('[data-topic-label]')].map(el => ({
      text: el.textContent,
      box: el.getBoundingClientRect(),
    }))
    const overlaps: string[] = []
    for (const [index, a] of labels.entries()) {
      for (const b of labels.slice(index + 1)) {
        if (a.box.left < b.box.right && a.box.right > b.box.left && a.box.top < b.box.bottom && a.box.bottom > b.box.top) {
          overlaps.push(`${a.text} <> ${b.text}`)
        }
      }
    }
    const zoomGroup = container.querySelector('button[aria-label="Zoom in"]')?.parentElement?.getBoundingClientRect()
    const underZoom = zoomGroup
      ? labels
          .filter(
            item =>
              item.box.left < zoomGroup.right &&
              item.box.right > zoomGroup.left &&
              item.box.top < zoomGroup.bottom &&
              item.box.bottom > zoomGroup.top,
          )
          .map(item => item.text)
      : []
    return { overlaps, underZoom }
  })
  expect(labelOverlap.overlaps).toEqual([])
  expect(labelOverlap.underZoom).toEqual([])

  await expect(map.locator('[data-prerequisite-link]')).toHaveCount(0)
  const prereqToggle = pane.getByRole('button', { name: 'Show prerequisites', exact: true })
  await prereqToggle.click()
  await expect(prereqToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(map.locator('[data-prerequisite-link]').first()).toBeVisible()
  await page.screenshot({ path: `test-results/learn-map-${testInfo.project.name}.png` })
  await prereqToggle.click()
  await expect(map.locator('[data-prerequisite-link]')).toHaveCount(0)

  if (testInfo.project.name === 'mobile') await topicButton.locator('circle').first().tap()
  else await topicButton.locator('circle').first().click()

  await expect(page).toHaveURL(/#\/learn\/[\w-]+$/)
  const topicUrl = page.url()
  const chatPane = pane.getByRole('region', { name: 'Chat pane' })
  await expect(chatPane.getByRole('heading', { name: topicTitle, exact: true })).toBeVisible()
  await expect(chatPane.getByText('0/100', { exact: true })).toBeVisible()
  await expect(chatPane.getByRole('button', { name: prereqTitle, exact: true })).toBeVisible()

  const objectivesToggle = pane.getByRole('button', { name: /Objectives · 0 of 3 proficient/ })
  await expect(objectivesToggle).toBeVisible()
  if (testInfo.project.name === 'mobile') {
    await expect(objectivesToggle).toHaveAttribute('aria-expanded', 'false')
    await objectivesToggle.click()
  }
  await expect(objectivesToggle).toHaveAttribute('aria-expanded', 'true')
  const objectivesList = pane.getByRole('list', { name: 'Objectives' })
  await expect(objectivesList.getByText(`Explain ${topicTitle} core concepts`, { exact: true })).toBeVisible()
  await expect(objectivesList.locator('[data-objective-state="untested"]')).toHaveCount(3)

  await page.screenshot({ path: `test-results/learn-topic-before-${testInfo.project.name}.png` })

  const activeComposer = pane.getByRole('textbox', { name: 'Message Learn' })
  await activeComposer.fill(`${topicTitle} enforces invariants at compile time.`)
  await pane.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(chatPane.getByText('17/100', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(objectivesList.locator('[data-objective-state="limited"]')).toHaveCount(1)
  await expect(objectivesList.getByText('Tested just now', { exact: true })).toBeVisible()

  const computingArea = map.getByRole('button', { name: 'Computing & Information', exact: true })
  await expect(computingArea.locator('[data-breadth-arc]')).toBeVisible()

  await page.screenshot({ path: `test-results/learn-topic-after-${testInfo.project.name}.png` })

  await page.reload()
  await expect(page).toHaveURL(topicUrl)
  await expect(chatPane.getByRole('heading', { name: topicTitle, exact: true })).toBeVisible()
  await expect(chatPane.getByText('17/100', { exact: true })).toBeVisible()

  await chatPane.getByRole('button', { name: prereqTitle, exact: true }).click()
  await expect(chatPane.getByRole('heading', { name: prereqTitle, exact: true })).toBeVisible()
  await expect(page).not.toHaveURL(topicUrl)

  if (testInfo.project.name === 'mobile') await computingArea.locator('circle').first().tap()
  else await computingArea.locator('circle').first().click()
  await expect(chatPane.getByRole('heading', { name: 'Computing & Information', exact: true })).toBeVisible()
  await expect(chatPane.getByText(/Breadth \d+% · Depth \d+/)).toBeVisible()
  await expect(chatPane.getByRole('meter', { name: 'Breadth' })).toBeVisible()
  await expect(chatPane.getByRole('meter', { name: 'Depth' })).toBeVisible()
})

test('Learn uses composer hints, shared icon controls, A-Z list credit, and draft retention', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const map = pane.getByRole('region', { name: 'Topic map' })

  const header = page.getByRole('banner')
  const controls = header.getByRole('group', { name: 'Layout controls' })
  const labels = await controls.getByRole('button').allTextContents()
  expect(labels.every(label => !label.trim())).toBe(true)
  const names = await controls.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
  expect(names).toEqual(
    testInfo.project.name === 'mobile'
      ? ['Show topics', 'Hide map', 'Hide chat']
      : ['Hide topics', 'Hide map', 'Hide chat', 'Show details'],
  )

  await expect(pane.getByRole('searchbox')).toBeHidden()
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  const search = pane.getByRole('searchbox')
  await expect(search).toBeFocused()
  if (testInfo.project.name === 'mobile') {
    const fontSize = await search.evaluate(element => parseFloat(getComputedStyle(element).fontSize))
    expect(fontSize).toBeGreaterThanOrEqual(16)
  }
  await search.fill('zzzz-no-match')
  await expect(map.getByText('No matching topics.')).toBeVisible()
  await pane.getByRole('button', { name: 'Clear search', exact: true }).click()
  await expect(search).toHaveValue('')
  await search.fill('Science')
  await search.press('Escape')
  await expect(search).toBeHidden()
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await expect(search).toHaveValue('Science')
  await search.fill('')
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await expect(search).toBeHidden()

  await pane.getByRole('radio', { name: 'List', exact: true }).click()
  await expect(pane.getByRole('radio', { name: 'List', exact: true })).toBeChecked()
  const rows = pane.getByRole('list', { name: 'Topics' }).getByRole('button')
  const rowNames = await rows.locator('[data-topic-name]').allTextContents()
  expect(rowNames.indexOf('SQL Indexes')).toBeLessThan(rowNames.indexOf('HTTP'))
  expect(rowNames.indexOf('HTTP')).toBeLessThan(rowNames.indexOf('Graph Theory'))
  await expect(
    pane.getByText('Areas follow the ten main classes of the Dewey Decimal Classification. DDC is a trademark of OCLC.'),
  ).toBeVisible()

  await pane.getByRole('radio', { name: 'Map', exact: true }).click()
  const science = map.getByRole('button', { name: 'Science', exact: true })
  if (testInfo.project.name === 'mobile') await science.tap()
  else await science.click()
  await expect(pane.getByRole('heading', { name: 'Science', exact: true })).toBeVisible()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveAttribute('placeholder', 'Ask about Science…')
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill('Keep this draft')
  await pane
    .getByTestId('message-box')
    .filter({ visible: true })
    .locator('input[type=file]')
    .setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  await pane.getByRole('button', { name: 'Back to home' }).click()
  await expect(pane.getByPlaceholder('What do you want to learn about?')).toBeVisible()
  await map.getByRole('button', { name: 'Science', exact: true }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toHaveValue('Keep this draft')
  await expect(pane.getByRole('button', { name: 'Remove draft.txt' })).toBeVisible()
})

test('split drags without a dead zone and panes hide, restore and persist under learn:split and learn:hidden', async ({
  page,
}, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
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
  expect(await page.evaluate(() => localStorage.getItem('moxy:learn:split'))).toBe(resized)

  await page.getByRole('banner').getByRole('button', { name: 'Hide chat' }).click()
  await expect(pane.getByRole('textbox', { name: 'Message Learn' })).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('moxy:learn:hidden'))).toBe('chat')

  await page.reload()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Show chat' })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Show chat' }).click()
  await expect(divider).toHaveAttribute('aria-valuenow', resized)

  await page.getByRole('banner').getByRole('button', { name: 'Hide map' }).click()
  await expect(pane.getByRole('region', { name: 'Topic map' })).toBeHidden()
  await page.getByRole('banner').getByRole('button', { name: 'Show map' }).click()
  await expect(pane.getByRole('region', { name: 'Topic map' })).toBeVisible()
})

test('map search dims misses and mouse and touch gestures move the map', async ({ page }, testInfo) => {
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const topicMap = pane.getByRole('region', { name: 'Topic map' })
  const svg = topicMap.locator(':scope > svg')
  const canvas = svg.locator(':scope > g')
  const science = topicMap.getByRole('button', { name: 'Science', exact: true })
  const religion = topicMap.getByRole('button', { name: 'Religion', exact: true })
  await pane.getByRole('button', { name: 'Search topics', exact: true }).click()
  await pane.getByRole('searchbox').fill('science')
  await expect(science).toHaveAttribute('opacity', '1')
  await expect(religion).toHaveAttribute('opacity', '0.14')
  await pane.getByRole('searchbox').fill('')
  const before = (await canvas.getAttribute('transform')) ?? ''
  await svg.dispatchEvent('wheel', { deltaY: -200, clientX: 200, clientY: 200 })
  await expect(canvas).not.toHaveAttribute('transform', before)
  const topicBefore = (await science.getAttribute('transform')) ?? ''
  const pointerType = testInfo.project.name === 'mobile' ? 'touch' : 'mouse'
  await science.dispatchEvent('pointerdown', { pointerId: 1, pointerType, button: 0, clientX: 200, clientY: 200 })
  await svg.dispatchEvent('pointermove', { pointerId: 1, pointerType, clientX: 240, clientY: 220 })
  await svg.dispatchEvent('pointerup', { pointerId: 1, pointerType })
  await expect(science).not.toHaveAttribute('transform', topicBefore)
  const zoomed = (await canvas.getAttribute('transform')) ?? ''
  await svg.dispatchEvent('pointerdown', { pointerId: 2, pointerType, button: 0, clientX: 100, clientY: 100 })
  await svg.dispatchEvent('pointermove', { pointerId: 2, pointerType, clientX: 130, clientY: 130 })
  await svg.dispatchEvent('pointerup', { pointerId: 2, pointerType })
  await expect(canvas).not.toHaveAttribute('transform', zoomed)
})

test('Moxy home clears the previously selected details', async ({ page }, testInfo) => {
  await page.goto('/')
  if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Tasks', exact: true }).click()
  await page.getByRole('button', { name: 'Upgrade Vite to 8' }).click()
  await expect(page.getByRole('complementary', { name: 'Details' })).toBeVisible()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  if (testInfo.project.name === 'desktop') await expect(page.getByRole('button', { name: 'Show details' })).toBeDisabled()
  await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Details' })).toHaveCount(0)
})

test('Learn sidebar shows groups, opens a topic on click, and Learn tab remembers the last topic', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile'
  const header = page.getByRole('banner')
  const pane = page.getByRole('region', { name: 'Learn', exact: true })
  const sidebar = page.getByRole('complementary', { name: 'Topics', exact: true })
  const nav = sidebar.getByRole('navigation', { name: 'Topics', exact: true })
  const freshTitle = `${isMobile ? 'SidebarMob' : 'SidebarDesk'} ${randomUUID().slice(0, 6)}`
  await pane.getByRole('textbox', { name: 'Message Learn' }).fill(`I want to learn ${freshTitle}`)
  await pane.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(pane.getByText(new RegExp(`Added ${freshTitle} under Computing & Information`))).toBeVisible({ timeout: 15_000 })
  if (isMobile) await header.getByRole('button', { name: 'Show topics', exact: true }).click()
  await expect(sidebar).toBeVisible()
  await expect(nav.getByRole('button', { name: /^Limited\s+\d+$/ })).toHaveAttribute('aria-expanded', 'true')
  const untestedToggle = nav.getByRole('button', { name: /^Untested\s+\d+$/ })
  await expect(untestedToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('button', { name: /^Proficient\s+\d+$/ })).toHaveAttribute('aria-expanded', 'true')
  await expect(nav.getByRole('button', { name: /SQL Indexes/ })).toBeVisible()
  await expect(nav.getByRole('button', { name: /Graph Theory/ })).toBeVisible()
  await expect(nav.getByRole('button', { name: /HTTP/ })).toBeVisible()
  await expect(nav.getByRole('button', { name: new RegExp(`^${freshTitle} Computing`) })).toBeHidden()
  await expect(nav.getByRole('button', { name: /^\d+ more$/ })).toBeVisible()
  await page.screenshot({ path: `test-results/learn-sidebar-${testInfo.project.name}.png` })
  await nav.getByRole('button', { name: /^\d+ more$/ }).click()
  await expect(untestedToggle).toHaveAttribute('aria-expanded', 'true')
  await nav.getByRole('button', { name: new RegExp(`^${freshTitle} Computing`) }).click()
  await expect(page).toHaveURL(/#\/learn\/[\w-]+$/)
  const rememberedUrl = page.url()
  if (isMobile) await expect(sidebar).toBeHidden()
  const chatPane = pane.getByRole('region', { name: 'Chat pane' })
  await expect(chatPane.getByRole('heading', { name: freshTitle, exact: true })).toBeVisible()
  await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
  await expect(page).toHaveURL(/#\/moxy$/)
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page).toHaveURL(rememberedUrl)
  await chatPane.getByRole('button', { name: 'Back to home', exact: true }).click()
  await expect(page).toHaveURL(/#\/learn$/)
  await sectionNavigation(page).getByRole('button', { name: 'Moxy', exact: true }).click()
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page).toHaveURL(/#\/learn$/)
  await page.evaluate(() => localStorage.setItem('moxy:learn:last-topic', 'missing-topic-id'))
  await page.goto('/#/moxy')
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page).toHaveURL(/#\/learn$/)
})
