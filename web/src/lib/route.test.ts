import { describe, expect, it } from 'vitest'

import { formatRoute, parseRoute, sameRoute } from './route'
import type { Route } from './route'

describe('Route URL parsing and formatting', () => {
  it('round-trips every route kind including topic routes', () => {
    const routes: Route[] = [
      { kind: 'moxy' },
      { kind: 'tasks' },
      { kind: 'learn' },
      { kind: 'learn', topicId: 'computing-information' },
      { kind: 'task', id: 'dark-mode' },
      { kind: 'worker', id: 'codex-pagination' },
      { kind: 'quota' },
      { kind: 'settings' },
    ]
    for (const route of routes) {
      const hash = formatRoute(route)
      expect(parseRoute({ hash, search: '' })).toEqual(route)
    }
  })

  it('supports task query links and default route fallbacks', () => {
    expect(parseRoute({ hash: '', search: '' })).toEqual({ kind: 'moxy' })
    expect(parseRoute({ hash: '', search: '' }, 'learn')).toEqual({ kind: 'learn' })
    expect(parseRoute({ hash: '', search: '?task=dark-mode' })).toEqual({ kind: 'task', id: 'dark-mode' })
    expect(parseRoute({ hash: '#/settings', search: '?task=dark-mode' })).toEqual({ kind: 'settings' })
    expect(parseRoute({ hash: '#/learn/bad%20id', search: '' })).toEqual({ kind: 'moxy' })
    expect(parseRoute({ hash: '#/tasks/bad%20id', search: '' })).toEqual({ kind: 'moxy' })
    expect(parseRoute({ hash: '#/workers/%E0%A4%A', search: '' })).toEqual({ kind: 'moxy' })
    expect(parseRoute({ hash: '#/tasks/a/b', search: '' })).toEqual({ kind: 'moxy' })
  })

  it('compares routes by kind and id', () => {
    expect(sameRoute({ kind: 'task', id: 'a' }, { kind: 'task', id: 'a' })).toBe(true)
    expect(sameRoute({ kind: 'task', id: 'a' }, { kind: 'task', id: 'b' })).toBe(false)
    expect(sameRoute({ kind: 'task', id: 'a' }, { kind: 'worker', id: 'a' })).toBe(false)
    expect(sameRoute({ kind: 'learn' }, { kind: 'learn' })).toBe(true)
    expect(sameRoute({ kind: 'learn', topicId: 'a' }, { kind: 'learn', topicId: 'a' })).toBe(true)
    expect(sameRoute({ kind: 'learn', topicId: 'a' }, { kind: 'learn', topicId: 'b' })).toBe(false)
    expect(sameRoute({ kind: 'learn' }, { kind: 'learn', topicId: 'a' })).toBe(false)
    expect(sameRoute({ kind: 'quota' }, { kind: 'quota' })).toBe(true)
  })
})
