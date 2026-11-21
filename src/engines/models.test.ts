import { describe, expect, it } from 'vitest'

import { checkModelChoice, ModelCatalog } from './models.js'

describe('model catalog', () => {
  it('loads only the requested engine, coalesces requests, and expires its cache', async () => {
    let calls = 0
    let now = 0
    const catalog = new ModelCatalog({
      installed: () => true,
      now: () => now,
      cacheMs: 100,
      probe: async () => {
        calls++
        return []
      },
    })
    await Promise.all([catalog.get('codex'), catalog.get('codex')])
    expect(calls).toBe(1)
    await catalog.get('agy')
    expect(calls).toBe(2)
    now = 101
    await catalog.get('codex')
    expect(calls).toBe(3)
  })

  it('reports failed discovery and retries on the next request', async () => {
    let calls = 0
    const catalog = new ModelCatalog({
      installed: () => true,
      probe: async () => {
        if (++calls === 1) throw new Error('not authenticated')
        return []
      },
    })
    expect(await catalog.get('codex')).toEqual({ engine: 'codex', models: [], error: 'not authenticated' })
    expect(await catalog.get('codex')).toEqual({ engine: 'codex', models: [], error: null })
  })

  it('does not probe missing or non-ACP engines and provides Claude CLI aliases', async () => {
    const catalog = new ModelCatalog({
      installed: engine => engine !== 'codex',
      probe: async () => {
        throw new Error('unexpected probe')
      },
    })
    expect((await catalog.get('codex')).error).toMatch(/not installed/)
    expect(await catalog.get('cursor')).toEqual({ engine: 'cursor', models: [], error: null })
    expect((await catalog.get('claude')).models.map(model => [model.id, model.efforts])).toEqual([
      ['opus', ['low', 'medium', 'high', 'xhigh', 'max']],
      ['sonnet', ['low', 'medium', 'high', 'xhigh', 'max']],
      ['haiku', []],
    ])
  })
})

describe('model choice', () => {
  const claude = () => new ModelCatalog({ installed: () => true }).get('claude')

  it('requires a listed model and one of its efforts', async () => {
    const models = await claude()
    expect(() => checkModelChoice(models, 'sonnet', 'medium')).not.toThrow()
    expect(() => checkModelChoice(models, undefined, 'medium')).toThrow('choose a Claude model: opus, sonnet, haiku')
    expect(() => checkModelChoice(models, 'opus')).toThrow('choose an effort for Claude opus: low, medium, high')
    expect(() => checkModelChoice(models, 'opus', 'huge')).toThrow('choose an effort for Claude opus')
  })

  it('takes no effort for a model without levels, and checks nothing when the engine lists no models', async () => {
    const models = await claude()
    expect(() => checkModelChoice(models, 'haiku')).not.toThrow()
    expect(() => checkModelChoice(models, 'haiku', 'low')).toThrow('Claude haiku has no effort levels')
    expect(() => checkModelChoice({ engine: 'grok', models: [], error: null })).not.toThrow()
  })
})
