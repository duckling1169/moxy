import { expect, test } from '@playwright/test'
import type { Snapshot } from '../src/contracts/api.js'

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
