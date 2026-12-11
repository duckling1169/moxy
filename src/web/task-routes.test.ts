import { expect, it } from 'vitest'

import type { TaskDetail } from '../contracts/api.js'
import type { NoteRead, NoteReference, RecallPage } from '../contracts/recall.js'
import { exec, execOk } from '../shared/exec.js'
import { brief, temporaryRepo } from '../testing/harness.js'
import { startTestMoxy, webCall, webJson } from '../testing/test-moxy.js'

it('serves linked note bodies separately and only to authorized task readers', async () => {
  const moxy = await startTestMoxy()
  const task = await moxy.tasks.create({ title: 'Update the release notes' })
  const other = await moxy.tasks.create({ title: 'Update the documentation' })
  const feedback = 'Keep the release notes short. '.repeat(200)
  await moxy.tasks.update(task.id, { feedback })

  const path = `/api/tasks/${task.id}`
  const taskResponse = await webJson<TaskDetail>(webCall(moxy, path))
  expect(JSON.stringify(taskResponse)).not.toContain('Keep the release notes short.')
  const note = taskResponse.noteRefs[0]
  expect(note).toBeDefined()
  const notePath = `${path}/notes/${note?.id}`
  const first = await webJson<NoteRead>(webCall(moxy, notePath))
  expect(first.nextOffset).toBeGreaterThan(0)
  const fullPath = `${notePath}?revision=${first.revision}`
  const rest = await webJson<NoteRead>(webCall(moxy, `${fullPath}&offset=${first.nextOffset}`))
  expect(first.body + rest.body).toBe(feedback)
  expect((await webCall(moxy, `${fullPath}&offset=100000`)).status).toBe(400)
  expect((await webCall(moxy, `${notePath}?offset=1`)).status).toBe(400)
  expect((await webCall(moxy, `/api/tasks/${other.id}/notes/${note?.id}`)).status).toBe(404)
  expect((await webCall(moxy, notePath, { headers: { 'Tailscale-User-Login': 'someone@example.net' } })).status).toBe(403)
  expect(JSON.stringify(await webJson(webCall(moxy, '/api/state')))).not.toContain('Keep the release notes short.')
})

it('pages through all linked note references', async () => {
  const moxy = await startTestMoxy()
  const task = await moxy.tasks.create({ title: 'Many notes' })
  for (let index = 0; index < 7; index++) await moxy.tasks.update(task.id, { feedback: `Feedback ${index + 1}` })
  const path = `/api/tasks/${task.id}`
  const first = await webJson<TaskDetail>(webCall(moxy, path))
  expect(first.noteRefs).toHaveLength(5)
  const rest = await webJson<RecallPage<NoteReference>>(webCall(moxy, `${path}/notes?offset=${first.noteRefsNextOffset}`))
  expect(rest.items).toHaveLength(2)
  expect(rest.nextOffset).toBeNull()
  expect(new Set([...first.noteRefs, ...rest.items].map(note => note.id)).size).toBe(7)
})

it('allows workers in linked repositories while delivering from the execution repository', async () => {
  const moxy = await startTestMoxy()
  const primary = await temporaryRepo()
  const secondary = await temporaryRepo()
  const unrelated = await temporaryRepo()
  await execOk(exec, ['git', '-C', secondary, 'switch', '-qc', 'secondary-branch'])
  const task = await moxy.tasks.create({ title: 'Cross-repo work', folder: primary, repos: [secondary] })
  expect(await webJson(webCall(moxy, '/api/repo-roots'))).toEqual(expect.arrayContaining([primary, secondary]))
  await expect(moxy.tasks.startWorker(task.id, { engine: 'claude', folder: unrelated, ...brief('Work') })).rejects.toThrow(
    'or an associated repository',
  )
  const worker = await moxy.tasks.startWorker(task.id, { engine: 'claude', folder: secondary, ...brief('Work') })
  await moxy.workers.settled(worker.id)
  expect(worker.repo).toMatchObject({ root: secondary, base: 'secondary-branch' })
  await moxy.tasks.update(task.id, { repos: [] })
  expect(moxy.tasks.get(task.id)).toMatchObject({ task: { repoRoot: primary }, repoRoots: [] })
  expect(await moxy.tasks.update(task.id, { status: 'completed', revision: 'HEAD', howToTry: 'Read README.md' })).toMatchObject({
    status: 'completed',
  })
})
