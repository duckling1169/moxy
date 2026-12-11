import { describe, expect, it } from 'vitest'

import type { ComposerMenu } from '@contracts/mentions'
import { addMention, applyEntry, findTrigger, menuEntries, serializeMentions } from './composer-menu'

const menu: ComposerMenu = {
  skills: [
    { name: 'manage-notes', description: 'Notes' },
    { name: 'organize-projects', description: 'Projects' },
    { name: 'notes-review', description: 'Review' },
  ],
  mentions: [
    { kind: 'task', id: 'eee2c6f1', label: 'Fix login' },
    { kind: 'repo', id: 'C:\\code\\moxy', label: 'moxy' },
    { kind: 'engine', id: 'codex', label: 'codex' },
  ],
}

describe('menu triggers', () => {
  it('opens at the start of the input and after whitespace', () => {
    expect(findTrigger('/no', 3)).toEqual({ char: '/', start: 0, query: 'no' })
    expect(findTrigger('ask @fi', 7)).toEqual({ char: '@', start: 4, query: 'fi' })
    expect(findTrigger('line\n@x', 7)).toEqual({ char: '@', start: 5, query: 'x' })
  })

  it('does not open inside words, paths or on an earlier line', () => {
    expect(findTrigger('a/b', 3)).toBeNull()
    expect(findTrigger('mail me@host', 12)).toBeNull()
    expect(findTrigger('see src/web', 11)).toBeNull()
    expect(findTrigger('@x\nplain', 8)).toBeNull()
  })

  it('keeps an absolute path inside the mention query', () => {
    expect(findTrigger('@C:/code/moxy', 13)).toEqual({ char: '@', start: 0, query: 'C:/code/moxy' })
    expect(findTrigger('@/srv/work/repo', 15)).toEqual({ char: '@', start: 0, query: '/srv/work/repo' })
  })
})

describe('menu filtering', () => {
  it('lists only skills for / and only references for @', () => {
    const skills = menuEntries({ char: '/', start: 0, query: '' }, menu)
    expect(skills.every(entry => entry.type === 'skill')).toBe(true)
    const mentions = menuEntries({ char: '@', start: 0, query: '' }, menu)
    expect(mentions.map(entry => entry.type === 'mention' && entry.mention.kind)).toEqual(['task', 'repo', 'engine'])
  })

  it('filters as you type and puts prefix matches first', () => {
    const names = menuEntries({ char: '/', start: 0, query: 'notes' }, menu).map(entry => entry.type === 'skill' && entry.name)
    expect(names).toEqual(['notes-review', 'manage-notes'])
    expect(menuEntries({ char: '@', start: 0, query: 'LOGIN' }, menu)).toHaveLength(1)
  })

  it('matches a typed absolute path against repo ids and shows nothing when nothing matches', () => {
    const found = menuEntries({ char: '@', start: 0, query: 'C:/code/moxy' }, menu)
    expect(found).toEqual([{ type: 'mention', mention: menu.mentions[1] }])
    expect(menuEntries({ char: '/', start: 0, query: 'manage-notes ' }, menu)).toEqual([])
    expect(menuEntries({ char: '@', start: 0, query: 'zzz' }, menu)).toEqual([])
  })

  it('never offers kinds the server did not list', () => {
    const entries = menuEntries({ char: '@', start: 0, query: '' }, menu)
    expect(JSON.stringify(entries)).not.toMatch(/project|note|worker/)
  })
})

describe('picking', () => {
  it('removes the typed query from the text for both skills and mentions', () => {
    expect(applyEntry({ text: 'use /man now', trigger: { char: '/', start: 4, query: 'man' }, caret: 8 })).toEqual({
      text: 'use now',
      caret: 4,
    })
    expect(applyEntry({ text: 'ask @cod', trigger: { char: '@', start: 4, query: 'cod' }, caret: 8 })).toEqual({ text: 'ask ', caret: 4 })
  })
})

describe('chip serialization', () => {
  it('sends only kind and id, once per chip', () => {
    const task = menu.mentions[0]
    const engine = menu.mentions[2]
    if (!task || !engine) throw new Error('no mention')
    const chips = addMention(addMention(addMention([], task), engine), task)
    expect(serializeMentions(chips)).toEqual([
      { kind: 'task', id: 'eee2c6f1' },
      { kind: 'engine', id: 'codex' },
    ])
  })
})
