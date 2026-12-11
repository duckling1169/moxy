import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { Notes } from './notes.js'
import { Projects } from './projects.js'

async function setup() {
  const database = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => database.close())
  database.prepare("INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('task', 'Task', 'in_progress', 'at', 'at')").run()
  return { database, notes: new Notes(database), projects: new Projects(database) }
}

it('searches notes by words and independent links with bounded excerpts and pagination', async () => {
  const { notes, projects } = await setup()
  const project = projects.create({ name: 'Internal', purpose: 'Decisions' })
  const repo = '/repo'
  const ids = Array.from(
    { length: 7 },
    (_, index) =>
      notes.create({
        title: `Searchable ${index}`,
        body: `${'x'.repeat(600)}\u0000 **markdown** 100% literal_`,
        taskIds: ['task'],
        projectIds: [project.id],
        repos: [repo],
      }).id,
  )
  notes.create({ title: 'Searchable elsewhere', body: '100%' })
  const query = { query: 'searchable 100%', taskId: 'task', projectId: project.id, repo }
  const first = notes.search(query)
  expect(first).toMatchObject({ nextOffset: 5, omittedCount: 2 })
  expect(first.items.map(item => item.id)).toEqual(ids.slice(2).reverse())
  expect(first.items.every(item => item.excerpt.includes('markdown') && item.excerptCharacters <= 300)).toBe(true)
  expect(notes.search({ ...query, offset: 5 })).toMatchObject({
    items: [{ id: ids[1] }, { id: ids[0] }],
    nextOffset: null,
    omittedCount: 0,
  })
  expect(notes.search({ query: 'literalZ' }).items).toEqual([])
  expect(notes.search({ query: 'elsewhere' }).items[0]?.excerpt).toBe('Searchable elsewhere')
  expect(notes.listForTask('task').items[0]).toEqual({ id: ids[6], title: 'Searchable 6', revision: 1 })
})

it('pages one immutable UTF-16 revision across writes, deletion and restore', async () => {
  const { notes } = await setup()
  const original = `  ${'x'.repeat(3997)}🌱\n**one**\n`
  const { id } = notes.create({ title: 'Versioned', body: original, taskIds: ['task'], repos: ['/first'] })
  const first = notes.read({ id })
  expect(first).toMatchObject({ revision: 1, bodyLength: original.length, returnedCharacters: 3999, nextOffset: 3999 })
  notes.update({ id, body: 'Second', repos: ['/second'] })
  expect(() => notes.read({ id, offset: 3999 })).toThrow()
  const next = notes.read({ id, revision: 1, offset: 3999 })
  expect(first.body + next.body).toBe(original)
  expect(next.nextOffset).toBeNull()
  expect(notes.delete(id)).toMatchObject({ revision: 3, bodyLength: 6 })
  expect(notes.list().items).toEqual([])
  expect(() => notes.read({ id })).toThrow()
  expect(notes.getForTask('task', { id })).toBeNull()
  expect(notes.read({ id, revision: 3 }).body).toBe('Second')
  expect(notes.restore({ id, revision: 1 })).toMatchObject({ revision: 4, repos: ['/first'], deletedAt: null })
  expect(notes.history({ id, limit: 2 })).toMatchObject({
    items: [{ revision: 4, bodyLength: original.length }, { revision: 3 }],
    omittedCount: 2,
  })
  expect(notes.history({ id }).items[0]).not.toHaveProperty('body')
  expect(notes.getForTask('task', { id })?.body).toBe(first.body)
})

it('keeps project links after retirement and rolls back invalid note and project writes', async () => {
  const { notes, projects } = await setup()
  const project = projects.create({ name: 'Internal', purpose: 'Decisions', taskIds: ['task'], repos: ['/project', '/project'] })
  expect(projects.list({ repo: '/project' }).items).toEqual([project])
  const retired = projects.retire(project.id)
  expect(retired).toMatchObject({ taskIds: ['task'], repos: ['/project'] })
  expect(retired.retiredAt).toBeTruthy()
  expect(projects.list({ taskId: 'task' }).items).toEqual([])
  expect(projects.list({ taskId: 'task', includeRetired: true }).items).toHaveLength(1)
  expect(projects.listForTask('task')).toHaveLength(1)
  expect(() => projects.create({ name: 'Bad links', purpose: 'Invalid', taskIds: ['missing'] })).toThrow()
  expect(() => notes.create({ title: 'Bad links', body: 'Invalid', taskIds: ['missing'] })).toThrow()
  expect(notes.list().items).toEqual([])
  expect(projects.list({ includeRetired: true }).items).toHaveLength(1)
})
