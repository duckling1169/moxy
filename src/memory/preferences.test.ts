import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { Database } from '../db/database.js'
import { splitPreferences } from '../db/preference-upgrade.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { Preferences } from './preferences.js'

async function open(): Promise<Preferences> {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  return new Preferences(database)
}

describe('splitPreferences', () => {
  it('makes one entry per top-level bullet and keeps nested lines with their parent', () => {
    const entries = splitPreferences(
      [
        '- **Commits**: ask before you commit or push.',
        '  - Use small commits.',
        '* Replies (mobile): keep them short',
        '- Prefer focused tests over broad end to end suites whenever possible today',
      ].join('\n'),
    )
    expect(entries).toEqual([
      { title: 'Commits', body: '**Commits**: ask before you commit or push.\n  - Use small commits.' },
      { title: 'Replies', body: 'Replies (mobile): keep them short' },
      {
        title: 'Prefer focused tests over broad end to end',
        body: 'Prefer focused tests over broad end to end suites whenever possible today',
      },
    ])
  })

  it('stores a blob without bullets as one entry and an empty blob as none', () => {
    expect(splitPreferences('Keep replies short.\nNo emoji.')).toEqual([
      { title: 'Keep replies short.\nNo emoji.'.split('\n')[0], body: 'Keep replies short.\nNo emoji.' },
    ])
    expect(splitPreferences('  \n')).toEqual([])
  })
})

describe('Preferences', () => {
  it('migrates the v13 blob into off entries, then standing instructions into startup entries, and backs up the old database', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const old = Database.open(path, { version: 13, statements: MOXY_SCHEMA.statements.slice(0, -2), upgrades: {} })
    old.prepare('UPDATE memory SET instructions = ?, preferences = ? WHERE id = 1').run('Be brief', '- **A**: one\n- B: two')
    old.close()
    const database = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => database.close())
    expect(existsSync(`${path}.v13.bak`)).toBe(true)
    expect(new Preferences(database).all()).toMatchObject([
      { id: 1, title: 'A', body: '**A**: one', loadOnStartup: false },
      { id: 2, title: 'B', body: 'B: two', loadOnStartup: false },
      { id: 3, title: 'Be brief', body: 'Be brief', loadOnStartup: true },
    ])
    expect(database.prepare("SELECT 1 AS found FROM sqlite_master WHERE name = 'memory'").get()).toBeUndefined()
  })

  it('splits standing instructions by blank line into startup entries titled by label or first words, then drops the memory table', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const old = Database.open(path, { version: 14, statements: MOXY_SCHEMA.statements.slice(0, -1), upgrades: {} })
    const instructions = [
      'Commits: ask before you commit or push.\nNever amend.',
      '',
      '  ',
      'Always answer in short plain sentences and avoid jargon unless asked',
      '\r\n',
      'This line has a colon but far too late in the sentence to be a label: really',
    ].join('\n')
    old.prepare('UPDATE memory SET instructions = ? WHERE id = 1').run(instructions)
    old.close()
    const database = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => database.close())
    expect(existsSync(`${path}.v14.bak`)).toBe(true)
    expect(new Preferences(database).all()).toMatchObject([
      { title: 'Commits', body: 'Commits: ask before you commit or push.\nNever amend.', loadOnStartup: true },
      {
        title: 'Always answer in short plain sentences',
        body: 'Always answer in short plain sentences and avoid jargon unless asked',
        loadOnStartup: true,
      },
      { title: 'This line has a colon but', loadOnStartup: true },
    ])
    expect(database.prepare("SELECT 1 AS found FROM sqlite_master WHERE name = 'memory'").get()).toBeUndefined()
  })

  it('adds no entries when the standing instructions were empty', async () => {
    const path = join(await temporaryHome(), 'moxy.db')
    const old = Database.open(path, { version: 14, statements: MOXY_SCHEMA.statements.slice(0, -1), upgrades: {} })
    old.close()
    const database = Database.open(path, MOXY_SCHEMA)
    onTestFinished(() => database.close())
    expect(new Preferences(database).all()).toEqual([])
  })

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
})
