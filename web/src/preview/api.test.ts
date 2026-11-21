import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('sandbox transport keeps mutations and files local and rejects runtime actions without network access', async () => {
  const network = vi.fn(() => {
    throw new Error('Preview must not access the network')
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', network)
  vi.stubGlobal('EventSource', network)
  const { api, readSnapshot, subscribe, uploadPath } = await import('./api')
  const changed = vi.fn()
  const unsubscribe = subscribe(changed)
  await api.settings({ limitsRefreshMinutes: 0 })
  await api.configure({ engine: 'claude', model: 'preview', effort: 'high' })
  const { id } = await api.upload(new File(['local'], 'local.txt', { type: 'text/plain' }))
  await api.send('A local message', 'local-message', [id])
  expect(readSnapshot()).toMatchObject({ settings: { limitsRefreshMinutes: 0 }, orchestrator: { engine: 'claude' } })
  expect(readSnapshot().conversation.at(-1)).toMatchObject({
    role: 'user',
    text: 'A local message',
    attachments: [{ id, name: 'local.txt' }],
  })
  expect(uploadPath(id)).toMatch(/^blob:/)
  expect(changed).toHaveBeenCalledTimes(3)
  unsubscribe()
  for (const action of [
    api.stop,
    api.sendNow,
    api.retry,
    api.pushInfo,
    api.pushSubscribe,
    api.pushUnsubscribe,
    api.pushTest,
    api.messageWorker,
    api.stopWorker,
  ]) {
    await expect(action()).rejects.toThrow('unavailable in Preview')
  }
  expect(network).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('pagehide'))
})
