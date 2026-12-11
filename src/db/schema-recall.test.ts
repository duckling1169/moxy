import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from 'vitest'
import { Notes } from '../recall/notes.js'
import { Preferences } from '../recall/preferences.js'
import { temporaryHome } from '../testing/harness.js'
import { Database } from './database.js'
import { repoRoots } from './repo-roots.js'
import { openV17 } from './schema-v17.test-helper.js'
import { MOXY_SCHEMA } from './schema.js'

const BODY = '  **markdown**\n\nwith embedded \u0000 and trailing newline\n'

function seed(path: string) {
  const before = openV17(path)
  before
    .prepare(
      `INSERT INTO tasks (id, title, repo_root, plan, notes, testing, status, revision, how_to_try, status_reason, replaced_by,
        waiting_on, created_at, updated_at) VALUES ('task', 'Task title', '/task-repo', 'Plan', ?, 'Tests', 'completed', 'sha',
        'Try', 'Reason', 'replacement', 'dependency', 'created', 'updated')`,
    )
    .run(BODY)
  before.prepare("INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES ('empty', 'Empty', 'in_progress', 'a', 'b')").run()
  before.prepare("INSERT INTO project_notes VALUES ('/legacy-repo', ?, 'legacy-updated'), ('/empty', '', 'ignored')").run(BODY)
  before.prepare("INSERT INTO preferences VALUES (3, 'Preference', 'Existing', 1, 'created', 'updated')").run()
  const task = before.prepare("SELECT * FROM tasks WHERE id = 'task'").get()
  before.close()
  return task
}

it('migrates existing task and repository markdown once and retains the original backup', async () => {
  const path = join(await temporaryHome(), 'moxy.db')
  const oldTask = seed(path)
  const upgraded = Database.open(path, MOXY_SCHEMA)
  const actual = upgraded.prepare("SELECT * FROM tasks WHERE id = 'task'").get()
  const { notes: original, ...rest } = oldTask ?? {}
  expect(original).toBe(BODY)
  expect(actual).toEqual(rest)
  expect(upgraded.prepare("SELECT name FROM sqlite_schema WHERE name = 'project_notes'").get()).toBeUndefined()
  expect(upgraded.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  expect(upgraded.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
  expect(upgraded.prepare('SELECT * FROM task_repo_links').all()).toEqual([])
  expect(repoRoots(upgraded)).toEqual(['/task-repo', '/legacy-repo'])

  const notes = new Notes(upgraded)
  const expected = [
    { title: 'Task title', source: { kind: 'task', ref: 'task' }, createdAt: 'created', updatedAt: 'updated', taskIds: ['task'] },
    {
      title: '/legacy-repo',
      source: { kind: 'repository', ref: '/legacy-repo' },
      createdAt: 'legacy-updated',
      updatedAt: 'legacy-updated',
    },
  ]
  for (const [index, match] of expected.entries()) {
    const id = index + 1
    expect(notes.read({ id })).toMatchObject({ ...match, body: BODY, revision: 1 })
    expect(notes.history({ id }).items).toHaveLength(1)
  }
  const prefs = new Preferences(upgraded)
  expect(prefs.history({ id: 3 }).items).toEqual([
    { id: 3, revision: 1, title: 'Preference', loadOnStartup: true, updatedAt: 'updated', bodyLength: 8, removed: false },
  ])
  upgraded.close()

  const backupPath = `${path}.v17.bak`
  expect(existsSync(backupPath)).toBe(true)
  const backup = new DatabaseSync(backupPath, { readOnly: true })
  expect(backup.prepare('PRAGMA user_version').get()?.user_version).toBe(17)
  expect(backup.prepare("SELECT notes FROM tasks WHERE id = 'task'").get()).toEqual({ notes: BODY })
  backup.close()

  const reopened = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => reopened.close())
  expect(new Notes(reopened).list().items).toHaveLength(2)
  const fresh = Database.open(join(await temporaryHome(), 'moxy.db'), MOXY_SCHEMA)
  onTestFinished(() => fresh.close())
  const shapes = (db: Database) => db.prepare('SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name').all()
  expect(shapes(reopened)).toEqual(shapes(fresh))
})
