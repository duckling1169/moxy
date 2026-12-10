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

test('iOS standalone geometry keeps the tab bar flush with the screen bottom', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile')
  await page.addInitScript(() => {
    const viewport = new EventTarget()
    Object.assign(viewport, { height: 797, width: 393, offsetTop: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { value: viewport })
  })
  await page.setViewportSize({ width: 393, height: 844 })
  await page.goto('/')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addStyleTag({ content: ':root { --app-safe-bottom: 34px; --app-safe-top: 20px; }' })
  const nav = page.getByRole('navigation')
  const setViewport = (height: number, offsetTop: number) =>
    page.evaluate(
      ([h, top]) => {
        if (!window.visualViewport) throw new Error('Missing visualViewport')
        Object.assign(window.visualViewport, { height: h, offsetTop: top })
        window.visualViewport.dispatchEvent(new Event('resize'))
        window.visualViewport.dispatchEvent(new Event('scroll'))
      },
      [height, offsetTop],
    )
  await setViewport(797, 0)
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(844)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
  await expect.poll(() => page.locator('header').evaluate(node => node.getBoundingClientRect().top)).toBe(20)
  await setViewport(844, 0)
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(844)
  await page.getByTestId('message-box').getByRole('textbox').focus()
  await setViewport(450, 0)
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(450)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('4px')
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--app-bottom-inset'))).toBe('0px')
  const box = await page.getByTestId('message-box').boundingBox()
  if (!box) throw new Error('Expected message-box bounding box')
  expect(box.y + box.height).toBeLessThan(450)
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--app-bottom'))).toBe('auto')
  await page.screenshot({ path: 'test-results/nav-keyboard.png' })
  await setViewport(797, 0)
  await expect.poll(() => nav.evaluate(node => node.getBoundingClientRect().bottom)).toBe(844)
  await expect.poll(() => nav.evaluate(node => getComputedStyle(node).paddingBottom)).toBe('34px')
  await page.screenshot({ path: 'test-results/nav-standalone-393.png' })
})
