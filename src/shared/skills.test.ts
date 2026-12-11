import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import { SkillLibrary, skillsRoot } from './skills.js'

async function skill(folder: string, name: string, description: string) {
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`)
}

async function library() {
  const root = await mkdtemp(join(tmpdir(), 'moxy-skills-'))
  return { root, builtIn: join(root, 'built-in'), user: join(root, 'user') }
}

it('discovers preference-review in the bundled skills', async () => {
  const { user } = await library()
  expect(new SkillLibrary(skillsRoot, user).list()).toContainEqual(
    expect.objectContaining({ name: 'preference-review', source: 'built-in' }),
  )
})

it('lets a user skill replace a built-in skill of the same name, reading both folders on each call', async () => {
  const { builtIn, user } = await library()
  const skills = new SkillLibrary(builtIn, user)
  expect(skills.list()).toEqual([])
  await skill(join(builtIn, 'audit'), 'audit', 'Built-in audit')
  expect(skills.list()).toEqual([
    { name: 'audit', description: 'Built-in audit', path: join(builtIn, 'audit', 'SKILL.md'), source: 'built-in' },
  ])
  await skill(join(user, 'audit'), 'audit', 'User audit')
  await skill(join(user, 'mine'), 'mine', 'Only mine')
  expect(skills.list()).toEqual([
    { name: 'audit', description: 'User audit', path: join(user, 'audit', 'SKILL.md'), source: 'user' },
    { name: 'mine', description: 'Only mine', path: join(user, 'mine', 'SKILL.md'), source: 'user' },
  ])
})

it('skips skills whose name does not match the folder', async () => {
  const { builtIn, user } = await library()
  await skill(join(builtIn, 'right'), 'wrong', 'Mismatch')
  await skill(join(builtIn, 'fine'), 'fine', 'Good')
  expect(new SkillLibrary(builtIn, user).list().map(item => item.name)).toEqual(['fine'])
})

it('attaches skills from both folders by name and reports available names for unknown ones', async () => {
  const { builtIn, user } = await library()
  await skill(join(builtIn, 'audit'), 'audit', 'Built-in audit')
  await skill(join(builtIn, 'plan'), 'plan', 'Built-in plan')
  await skill(join(user, 'audit'), 'audit', 'User audit')
  const skills = new SkillLibrary(builtIn, user)
  const prompt = skills.attach('Review', ['audit', 'plan', 'audit'])
  expect(prompt).toContain(`- audit: User audit — ${join(user, 'audit', 'SKILL.md')}`)
  expect(prompt).toContain(`- plan: Built-in plan — ${join(builtIn, 'plan', 'SKILL.md')}`)
  expect(prompt).not.toContain('Built-in audit')
  expect(skills.attach('Review')).toBe('Review')
  expect(() => skills.attach('Review', ['missing'])).toThrow(/Unknown skill "missing".*audit, plan/)
})

it('validates saved skills and refuses to delete built-in or missing ones', async () => {
  const { builtIn, user } = await library()
  await skill(join(builtIn, 'plan'), 'plan', 'Built-in plan')
  const skills = new SkillLibrary(builtIn, user)
  expect(() => skills.save({ name: 'Bad Name', description: 'x', body: 'y' })).toThrow()
  expect(() => skills.save({ name: 'ok', description: 'two\nlines', body: 'y' })).toThrow('one line')
  expect(() => skills.save({ name: 'ok', description: '  ', body: 'y' })).toThrow()
  expect(() => skills.remove('plan')).toThrow('built-in')
  expect(() => skills.remove('absent')).toThrow('No user skill')
  expect(skills.list().map(item => item.name)).toEqual(['plan'])
})
