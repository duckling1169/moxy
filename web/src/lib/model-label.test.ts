import { describe, expect, it } from 'vitest'

import { formatModelLabel } from './model-label'

const models = [{ id: 'opus-v1', label: 'Opus', efforts: ['high'], isDefault: true }]

describe('formatModelLabel', () => {
  it('uses the catalog display label and capitalizes the effort', () => {
    expect(formatModelLabel({ model: 'opus-v1', effort: 'high' }, models, 'Claude')).toBe('Opus High')
  })

  it('falls back to a stored ID or the engine name', () => {
    expect(formatModelLabel({ model: 'retired', effort: 'low' }, models, 'Claude')).toBe('retired Low')
    expect(formatModelLabel({ model: null, effort: null }, [], 'Claude')).toBe('Claude')
  })
})
