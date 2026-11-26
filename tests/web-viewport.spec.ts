import { expect, test } from '@playwright/test'
import { sectionNavigation } from './viewport.js'

test('the phone and iPad-width headers fit their titles and controls', async ({ page }, testInfo) => {
  const phone = testInfo.project.name === 'mobile'
  const width = phone ? 390 : 820
  await page.setViewportSize({ width, height: phone ? 844 : 1180 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await page.addStyleTag({ content: ':root { --app-safe-top: 24px; }' })
  const header = page.getByRole('banner')
  const title = (name: string) => header.getByText(name, { exact: true }).filter({ visible: true })
  await expect(title('Moxy')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: `test-results/header-moxy-${width}.png` })
  await sectionNavigation(page).getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(title('Learn')).toBeInViewport({ ratio: 1 })
  const layout = header.getByRole('group', { name: 'Layout controls' })
  const controls = phone ? ['Show topics', 'Hide map', 'Hide chat'] : ['Hide topics', 'Hide map', 'Hide chat', 'Show details']
  for (const name of controls) await expect(layout.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  if (!phone) await expect(header.getByRole('button', { name: 'Settings', exact: true })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: `test-results/header-learn-${width}.png` })
})

test('phone shell follows the visible viewport without doubled safe areas', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  await page.addInitScript(() => {
    const viewport = new EventTarget()
    Object.assign(viewport, { height: 700, width: 390, offsetTop: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { value: viewport })
  })
  await page.setViewportSize({ width: 390, height: 852 })
  await page.goto('/')
  await page.emulateMedia({ colorScheme: 'dark' })
  const nav = page.getByRole('navigation')
  await expect(nav).toBeVisible()
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(700)
  await page.addStyleTag({ content: ':root { --app-safe-bottom: 34px; --app-safe-top: 20px; }' })
  for (const size of [
    { width: 360, height: 640 },
    { width: 393, height: 852 },
    { width: 390, height: 946 },
  ]) {
    await page.setViewportSize(size)
    await page.evaluate(height => {
      if (!window.visualViewport) throw new Error('Missing visualViewport')
      Object.assign(window.visualViewport, { height, offsetTop: 0 })
      window.visualViewport.dispatchEvent(new Event('resize'))
    }, size.height)
    await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(size.height)
    await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
    await expect.poll(() => page.locator('header').evaluate(node => node.getBoundingClientRect().top)).toBe(20)
    await page.screenshot({ path: `test-results/nav-${size.width}-${size.height}.png` })
  }
  await page.getByPlaceholder("What's up?").focus()
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Missing visualViewport')
    Object.assign(window.visualViewport, { height: 420, offsetTop: 55 })
    window.visualViewport.dispatchEvent(new Event('resize'))
    window.visualViewport.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(475)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('4px')
  const box = await page.getByTestId('message-box').boundingBox()
  if (!box) throw new Error('Expected message-box bounding box')
  expect(box.y + box.height).toBeLessThan(475)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(946)
  await page.screenshot({ path: 'test-results/nav-keyboard.png' })
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Missing visualViewport')
    Object.assign(window.visualViewport, { height: 946, offsetTop: 0 })
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(946)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Missing visualViewport')
    Object.assign(window.visualViewport, { height: 912 })
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(946)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
  await page.screenshot({ path: 'test-results/nav-safe-area-390.png' })
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Missing visualViewport')
    Object.assign(window.visualViewport, { height: 945.75 })
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(945.75)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Missing visualViewport')
    Object.assign(window.visualViewport, { height: 473, offsetTop: 100, scale: 2 })
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(945.75)
})
