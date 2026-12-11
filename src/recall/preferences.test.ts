import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { Preferences } from './preferences.js'

async function open(): Promise<Preferences> {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return new Preferences(database)
}

describe('Preferences', () => {
  it('creates, lists without bodies, edits and deletes entries', async () => {
    const preferences = await open()
    const first = preferences.update({ title: 'Commits', body: 'Ask before commit' }) as { id: number }
    preferences.update({ title: 'Style', body: 'No emoji', loadOnStartup: true })
    expect(preferences.list()).toEqual([
      { id: first.id, title: 'Commits', loadOnStartup: false },
      { id: first.id + 1, title: 'Style', loadOnStartup: true },
    ])
    expect(preferences.update({ id: first.id, loadOnStartup: true })).toMatchObject({
      title: 'Commits',
      body: 'Ask before commit',
      loadOnStartup: true,
    })
    expect(preferences.update({ id: first.id, body: 'Ask before push' })).toMatchObject({ body: 'Ask before push', loadOnStartup: true })
    expect(preferences.update({ id: first.id, remove: true })).toEqual({ id: first.id, removed: true })
    expect(preferences.list().map(entry => entry.title)).toEqual(['Style'])
    expect(() => preferences.update({ id: first.id, body: 'x' })).toThrow('not found')
    expect(() => preferences.update({ title: 'No body' })).toThrow('body is required')
    expect(() => preferences.update({ title: 'x', body: 'y'.repeat(4001) })).toThrow('at most')
  })

  it('searches title and body case-insensitively and requires every word', async () => {
    const preferences = await open()
    preferences.update({ title: 'Commits', body: 'Ask before you PUSH to main' })
    preferences.update({ title: 'Pushes', body: 'Never force' })
    preferences.update({ title: 'Style', body: 'No emoji' })
    expect(preferences.search('push').map(entry => entry.title)).toEqual(['Commits', 'Pushes'])
    expect(preferences.search('ask MAIN').map(entry => entry.title)).toEqual(['Commits'])
    expect(preferences.search('missing')).toEqual([])
    expect(preferences.search('commits')[0]?.body).toBe('Ask before you PUSH to main')
    expect(() => preferences.search('  ')).toThrow('query')
  })

  it('reads and restores earlier preference revisions after removal without reusing the id', async () => {
    const preferences = await open()
    const { id } = preferences.update({ title: 'Standing rule', body: 'First', loadOnStartup: true })
    preferences.update({ id, body: 'Second', loadOnStartup: false })
    preferences.update({ id, remove: true })
    expect(preferences.all()).toEqual([])
    expect(preferences.update({ title: 'New', body: 'Unrelated' }).id).toBeGreaterThan(id)
    expect(preferences.history({ id, limit: 2 })).toMatchObject({
      nextOffset: 2,
      omittedCount: 1,
      items: [
        { revision: 3, removed: true },
        { revision: 2, removed: false, loadOnStartup: false },
      ],
    })
    expect(preferences.get(id, 1)).toMatchObject({ body: 'First', loadOnStartup: true })
    expect(preferences.restore({ id, revision: 1 })).toMatchObject({ body: 'First', loadOnStartup: true })
    expect(preferences.history({ id }).items.map(version => version.revision)).toEqual([4, 3, 2, 1])
    expect(preferences.get(id).body).toBe('First')
  })
})
