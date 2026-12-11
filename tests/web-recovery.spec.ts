import { expect, test } from '@playwright/test'

import type { Snapshot } from '../src/contracts/api.js'

test('an automatically reopened stream fetches messages from the restarted server', async ({ page }) => {
  const initial = (await (await page.request.get('/api/state')).json()) as Snapshot
  const text = 'Written while the server was restarting'
  const restored = {
    ...initial,
    revision: 1,
    conversation: [{ role: 'user', inboxId: 999, source: 'user:999', text, at: new Date().toISOString(), orchestratorTurnId: null }],
  }
  let online = false
  await page.route('**/api/state', route => (online ? route.fulfill({ json: restored }) : route.abort()))
  await page.addInitScript(snapshot => {
    class RestartingEvents extends EventTarget {
      constructor() {
        super()
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(snapshot) })))
        for (const type of ['open', 'error']) window.addEventListener('stream-' + type, () => this.dispatchEvent(new Event(type)))
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: RestartingEvents })
  }, initial)
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message Moxy' })).toBeVisible()
  await Promise.all([
    page.waitForEvent('requestfailed', req => req.url().endsWith('/api/state')),
    page.evaluate(() => window.dispatchEvent(new Event('stream-error'))),
  ])
  online = true
  await page.evaluate(() => window.dispatchEvent(new Event('stream-open')))
  await expect(page.getByText(text)).toBeVisible()
  const composer = page.getByRole('textbox', { name: 'Message Moxy' })
  await composer.fill('Draft across a build change')
  await page
    .getByTestId('message-box')
    .locator('input[type=file]')
    .setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') })
  await page.route('**/', route =>
    route.request().isNavigationRequest()
      ? route.continue()
      : route.fulfill({ contentType: 'text/html', body: '<script type="module" src="/assets/new-build.js"></script>' }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('stream-error')))
  await Promise.all([page.waitForEvent('domcontentloaded'), page.evaluate(() => window.dispatchEvent(new Event('stream-open')))])
  await expect(composer).toHaveValue('Draft across a build change')
  await expect(page.getByText('draft.txt')).toBeVisible()
})

test('an offline server can reconnect without reloading or clearing the draft', async ({ page }) => {
  const snapshot = (await (await page.request.get('/api/state')).json()) as Snapshot
  await page.clock.install()
  await page.addInitScript(initial => {
    let connectionCount = 0
    class MockEvents extends EventTarget {
      constructor() {
        super()
        connectionCount++
        if (connectionCount === 1) return
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('state', { data: JSON.stringify(initial) })))
        window.addEventListener('preview-disconnect', () => this.dispatchEvent(new Event('error')), { once: true })
      }
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { value: MockEvents })
  }, snapshot)
  await page.goto('/')
  await expect(page.getByText('Connecting to Moxy…')).toBeVisible()
  await page.clock.fastForward(16_000)
  await expect(page.getByText("Can't connect to Moxy")).toBeVisible()
  await page.getByRole('button', { name: 'Reconnect' }).click()
  const input = page.getByRole('textbox', { name: 'Message Moxy' })
  await input.fill('Keep this draft')
  await page.evaluate(() => window.dispatchEvent(new Event('preview-disconnect')))
  await page.clock.fastForward(16_000)
  await expect(input).toBeDisabled()
  await page.getByRole('button', { name: 'Reconnect' }).click()
  await expect(input).toBeEnabled()
  await expect(input).toHaveValue('Keep this draft')
})

test('retrying an unsent message keeps the draft and submission ID', async ({ page }) => {
  const ids: string[] = []
  await page.route('**/api/messages', route => {
    const body = route.request().postDataJSON() as { id: string }
    ids.push(body.id)
    return ids.length === 1 ? route.abort() : route.continue()
  })
  await page.goto('/')
  const composer = page.getByTestId('message-box')
  const input = composer.getByRole('textbox')
  await input.fill('Please keep this draft')
  await composer.getByRole('button', { name: /^(Send|Queue message)$/ }).click()
  await expect(page.getByRole('alert').getByText("Couldn't send your message")).toBeVisible()
  await expect(input).toHaveValue('Please keep this draft')
  await page.getByRole('button', { name: 'Retry send' }).click()
  await expect(input).toHaveValue('')
  expect(ids).toEqual([ids[0], ids[0]])
})

test('a failed worker lets you reuse and edit the last prompt', async ({ page }) => {
  await page.route('**/api/workers/codex-pagination/message', route => route.abort())
  await page.goto('/#/workers/codex-pagination')
  await page.getByRole('button', { name: 'Reuse last prompt' }).click()
  const input = page.getByRole('textbox', { name: 'Message this worker' })
  await expect(input).toHaveValue('Keep page number in URL.')
  await input.fill('Please fix the type error first.')
  await page.getByTestId('worker-message-box').getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toContainText("Check the worker's turns before sending again.")
  await expect(input).toHaveValue('Please fix the type error first.')
})

test('an engine sign-in error explains where to sign in and lets you retry the model list', async ({ page }) => {
  let signedIn = false
  await page.route('**/api/models/*', route => (signedIn ? route.continue() : route.fulfill({ status: 401 })))
  await page.goto('/')
  await expect(page.getByRole('alert').getByText(/Sign in to .* on the computer running Moxy/)).toBeVisible()
  signedIn = true
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.startsWith('/api/models/') && response.ok()),
    page.getByRole('button', { name: 'Retry model list' }).click(),
  ])
  await expect(page.getByRole('alert').getByText(/Sign in to/)).toHaveCount(0)
})
