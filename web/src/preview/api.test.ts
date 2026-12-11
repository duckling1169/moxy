import { afterEach, expect, test, vi } from 'vitest'

import { matchesTopic } from '../../../src/contracts/learn'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('sandbox transport keeps mutations, Learn chats, and files local without network access', async () => {
  const network = vi.fn(() => {
    throw new Error('Preview must not access the network')
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', network)
  vi.stubGlobal('EventSource', network)
  const { api, readSnapshot, subscribe, uploadPath } = await import('./api')
  const changed = vi.fn()
  const unsubscribe = subscribe(changed)

  expect(readSnapshot().learnTopics).toHaveLength(52)
  const pandas = readSnapshot().learnTopics.find(topic => topic.id === 'pandas')
  const groupby = readSnapshot().learnTopics.find(topic => topic.id === 'groupby')
  expect(pandas).toMatchObject({ score: null, breadth: 100, depth: 63 })
  expect(groupby).toMatchObject({ score: 48, breadth: null, depth: null, due: true })
  if (!groupby) throw new Error('Expected groupby sample topic')
  expect(matchesTopic(groupby, 'DATA ANALYSIS')).toBe(true)

  await api.settings({ limitsRefreshMinutes: 0 })
  await api.configure({ engine: 'claude', model: 'preview', effort: 'high' })
  const { id } = await api.upload(new File(['local'], 'local.txt', { type: 'text/plain' }))
  await api.send({ text: 'A local message', id: 'local-message', attachments: [id] })
  expect(readSnapshot()).toMatchObject({ settings: { limitsRefreshMinutes: 0 }, orchestrator: { engine: 'claude' } })
  expect(readSnapshot().conversation.at(-1)).toMatchObject({
    role: 'user',
    text: 'A local message',
    attachments: [{ id, name: 'local.txt' }],
  })
  expect(uploadPath(id)).toMatch(/^blob:/)

  await api.learnSend('home', { text: 'I want to learn Rust', id: 'learn-home-1', attachments: [] })
  expect(readSnapshot().learnTopics).toHaveLength(55)
  const rust = readSnapshot().learnTopics.find(topic => topic.title === 'Rust')
  expect(rust?.parents).toEqual(['programming'])
  expect(rust?.subtopics).toHaveLength(2)
  const homeChat = await api.learnChat('home')
  expect(homeChat.entries).toHaveLength(2)
  expect(homeChat.entries[1]).toMatchObject({
    role: 'orchestrator',
    turn: { output: expect.stringContaining('Added Rust under Programming') as string },
  })

  const bayesBefore = await api.learnChat('bayes')
  expect(bayesBefore.objectives).toHaveLength(3)
  expect(bayesBefore.entries).toHaveLength(2)
  await api.learnSend('bayes', { text: 'I predict the prior matters.', id: 'bayes-1', attachments: [id] })
  const bayesAfter = await api.learnChat('bayes')
  expect(bayesAfter.entries).toHaveLength(4)
  expect(bayesAfter.entries[2]).toMatchObject({
    role: 'user',
    text: 'I predict the prior matters.',
    attachments: [{ id, name: 'local.txt' }],
  })

  expect(changed).toHaveBeenCalledTimes(5)
  unsubscribe()
  for (const action of [
    api.stop,
    api.sendNow,
    api.retry,
    api.learnStop,
    api.learnRetry,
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
