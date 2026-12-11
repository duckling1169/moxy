import { readFile } from 'node:fs/promises'

import { expect, it } from 'vitest'

import type { NoteMeta, NoteRead, NoteSummary, Project, RecallPage } from '../contracts/recall.js'
import { connectMcp } from '../testing/mcp-client.js'
import { startTestMoxy } from '../testing/test-moxy.js'

async function setup() {
  const moxy = await startTestMoxy()
  const client = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp`, await readFile(moxy.paths.mcpToken, 'utf8'))
  const call = async <R>(name: string, args: Record<string, unknown> = {}): Promise<R> => {
    const reply = await client.callTool({ name, arguments: args })
    expect(reply.isError).not.toBe(true)
    const text = (reply.content as { text: string }[])[0]?.text
    if (text === undefined) throw new Error(`Expected a payload from ${name}`)
    return JSON.parse(text) as R
  }
  return { client, call }
}

it('discovers scoped note references and continues a pinned revision through MCP after an edit', async () => {
  const { client, call } = await setup()
  try {
    const skills = await call<{ name: string }[]>('skill_list')
    expect(skills.map(skill => skill.name)).toEqual(expect.arrayContaining(['manage-notes', 'organize-projects', 'preference-review']))

    const task = await call<{ id: string }>('task_create', { title: 'Reduce preview latency' })
    const project = await call<Project>('project_create', { name: 'Fast previews', purpose: 'Shorten feedback loops', taskIds: [task.id] })
    expect((await call<RecallPage<Project>>('project_list', { taskId: task.id })).items.map(item => item.id)).toEqual([project.id])
    const body = 'x'.repeat(4200) + ' measured 500 ms on the phone.'
    const note = await call<Pick<NoteMeta, 'id' | 'revision'>>('note_create', {
      title: 'Latency baseline',
      body,
      taskIds: [task.id],
      projectIds: [project.id],
    })
    expect(note).not.toHaveProperty('body')
    const found = await call<RecallPage<NoteSummary>>('note_search', { query: 'baseline measured', projectId: project.id })
    expect(found.items.map(item => item.id)).toEqual([note.id])
    expect(found.items[0]?.excerpt).toContain('measured')
    expect(found.items[0]?.excerpt.length).toBeLessThanOrEqual(300)

    const first = await call<NoteRead>('note_read', { id: note.id })
    expect(first).toMatchObject({ revision: note.revision, nextOffset: 4000, returnedCharacters: 4000 })
    await call('note_update', { id: note.id, body: 'Replacement observation' })
    const next = await call<NoteRead>('note_read', { id: note.id, revision: first.revision, offset: first.nextOffset })
    expect(first.body + next.body).toBe(body)
    expect(next.nextOffset).toBeNull()

    await call('project_retire', { id: project.id })
    expect((await call<Project>('project_read', { id: project.id })).taskIds).toEqual([task.id])
    await call('note_delete', { id: note.id })
    expect((await call<RecallPage<NoteSummary>>('note_list', { taskId: task.id })).items).toEqual([])
    expect((await call<RecallPage<NoteMeta>>('note_history', { id: note.id })).items).toHaveLength(3)
    await call('note_restore', { id: note.id, revision: note.revision })
    expect((await call<NoteRead>('note_read', { id: note.id })).body).toBe(first.body)
  } finally {
    await client.close()
  }
})

it('reads and restores a deleted preference through its own tools', async () => {
  const { client, call } = await setup()
  try {
    const { id } = await call<{ id: number }>('preference_update', {
      title: 'Preview checks',
      body: 'Check the phone layout',
      loadOnStartup: true,
    })
    await call('preference_update', { id, remove: true })
    const history = await call<RecallPage<{ revision: number; removed: boolean }>>('preference_history', { id })
    expect(history.items).toMatchObject([{ removed: true }, { removed: false }])
    const revision = history.items[1]?.revision
    expect(revision).toBeDefined()
    expect(await call('preference_get', { id, revision })).toMatchObject({ body: 'Check the phone layout', loadOnStartup: true })
    expect(await call('preference_restore', { id, revision })).not.toHaveProperty('body')
    expect(await call('preference_get', { id })).toMatchObject({ body: 'Check the phone layout', loadOnStartup: true })
  } finally {
    await client.close()
  }
})
