import { expect, it } from 'vitest'
import { resolve } from 'node:path'
import { attachSkills } from './skills.js'

it('attaches selected metadata and the Impeccable usage note', () => {
  const prompt = attachSkills('Review', ['impeccable'])
  expect(prompt).toContain(resolve('skills', 'impeccable', 'SKILL.md'))
  expect(prompt).toContain(resolve('skills', 'impeccable', 'MOXY.md'))
  expect(prompt).not.toContain('creative-ideation')
  expect(attachSkills('Review')).toBe('Review')
})

it('reports available names for unknown skills', () => {
  expect(() => attachSkills('Review', ['missing'])).toThrow(/Unknown skill "missing".*creative-ideation/)
})
