import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { describe, expect, it } from 'vitest'

import type { MoxyOptions } from './app-options.js'
import type { WorkerChanges } from './contracts/api.js'
import { Database, DatabaseInUseError } from './db/database.js'
import { MOXY_SCHEMA } from './db/schema.js'
import type { TurnResult } from './engines/adapters/adapter.js'
import { ConversationStore, userMessage } from './orchestrator/store.js'
import { exec, execOk } from './shared/exec.js'
import { moxyPaths } from './shared/paths.js'
import { echoAdapter, FakeAdapter } from './testing/fake-adapter.js'
import { temporaryHome, temporaryRepo } from './testing/harness.js'
import { startTestMoxy } from './testing/test-moxy.js'
import { MoxyClient } from './web/client.js'
import { WorkerStore } from './workers/store.js'

const start = (options: MoxyOptions = {}) => startTestMoxy(options)

describe('startMoxy', () => {
  it('stops cleanly and releases the data home for a subsequent start', async () => {
    const adapter = echoAdapter()
    const moxy = await start({ adapters: adapter })
    await moxy.stop()
    expect(adapter.stopped).toBe(1)

    await start({ home: moxy.paths.home })
  })

  it('reconciles interrupted orchestrator turns on startup and replays their messages', async () => {
    const paths = moxyPaths(await temporaryHome())
    const database = Database.open(paths.database, MOXY_SCHEMA)
    const conversation = new ConversationStore(database)
    conversation.receive(userMessage('Finish this', 'crash'))
    conversation.beginTurn()
    database.close()

    const moxy = await start({ home: paths.home })
    await moxy.loop.idle()
    const turns = moxy.conversation.conversation().flatMap(entry => (entry.role === 'orchestrator' ? [entry.turn.status] : []))
    expect(turns).toEqual(['cancelled', 'completed'])
  })

  it('stops despite an orchestrator that never finishes its prompt or cancel', async () => {
    let markRunning = () => {}
    const running = new Promise<void>(resolve => {
      markRunning = resolve
    })
    const hung = {
      forEngine: () => ({
        newSession: async () => ({
          id: null,
          loaded: false,
          prompt: () => {
            markRunning()
            return new Promise<TurnResult>(() => {})
          },
          cancel: () => new Promise<void>(() => {}),
          close: async () => {},
        }),
        loadSession: async () => {
          throw new Error('unexpected')
        },
      }),
      reconcileSessions: async () => [],
      stop: async () => {},
    }
    const moxy = await startTestMoxy({ adapters: hung })
    moxy.conversation.receive(userMessage('Do this', 'hung-orchestrator'))
    moxy.loop.wake()
    await running
    await moxy.stop()
    await start({ home: moxy.paths.home })
  })

  it('keeps the machine awake only while a turn runs', async () => {
    const held: boolean[] = []
    const adapter = new FakeAdapter()
    const moxy = await startTestMoxy({ adapters: adapter, keepAwake: { set: active => held.push(active), release: () => {} } })
    moxy.conversation.receive(userMessage('Work on it', 'awake'))
    moxy.loop.wake()
    await adapter.promptCount(1)
    await expect.poll(() => held.at(-1)).toBe(true)
    const firstRecord = adapter.records[0]
    if (!firstRecord) throw new Error('Expected prompt record')
    adapter.answer(firstRecord.key, { output: 'Done.', error: null, nativeSessionId: null })
    await expect.poll(() => held.at(-1)).toBe(false)
  })

  it('refuses a second Moxy on the same data home without stopping the first', async () => {
    const first = await start()
    const secondAdapter = echoAdapter()
    await expect(start({ home: first.paths.home, adapters: secondAdapter })).rejects.toThrow(DatabaseInUseError)
    expect(secondAdapter.stopped).toBe(0)
  })

  it('answers a message through the local API and serves the orchestrator its tools', async () => {
    const adapter = echoAdapter()
    const moxy = await start({ adapters: adapter })
    const client = new MoxyClient(`http://127.0.0.1:${moxy.webPort}`, await readFile(moxy.paths.webToken, 'utf8'))
    const posted = await client.post('Hello', 'first')
    expect(posted).toEqual({ source: 'user:first', received: true })
    expect(await client.post('Hello', 'first')).toEqual({ source: 'user:first', received: false })
    expect(await client.reply(posted.source, 10)).toMatchObject({ status: 'completed', output: 'You said: Hello' })

    const sessionOptions = adapter.records.at(-1)?.options
    expect(sessionOptions).toMatchObject({
      cwd: moxy.paths.orchestratorWorkspace,
      mcp: { url: `http://127.0.0.1:${moxy.mcpPort}/mcp` },
    })
    const mcpEndpoint = sessionOptions?.mcp
    if (!mcpEndpoint) throw new Error('Expected MCP endpoint in session options')
    const mcp = new Client({ name: 'test', version: '1' })
    await mcp.connect(
      new StreamableHTTPClientTransport(new URL(mcpEndpoint.url), {
        requestInit: { headers: { Authorization: `Bearer ${mcpEndpoint.token}` } },
      }),
    )
    const registered = (await mcp.listTools()).tools
    expect(registered.find(tool => tool.name === 'preference_get')?.annotations?.readOnlyHint).toBe(true)
    expect(registered.map(tool => tool.name).sort()).toEqual([
      'follow_up_cancel',
      'follow_up_create',
      'follow_up_list',
      'history_read',
      'history_search',
      'image_attach',
      'limit_list',
      'model_list',
      'moxy_restart',
      'notes_read',
      'notes_update',
      'preference_get',
      'preference_list',
      'preference_search',
      'preference_update',
      'skill_delete',
      'skill_list',
      'skill_save',
      'task_create',
      'task_get',
      'task_list',
      'task_update',
      'usage_list',
      'worker_list',
      'worker_merge',
      'worker_message',
      'worker_result',
      'worker_start',
      'worker_stop',
    ])
    const created = await mcp.callTool({ name: 'task_create', arguments: { title: 'Notes' } })
    expect(await mcp.callTool({ name: 'model_list', arguments: { engine: 'codex' } })).toMatchObject({
      content: [{ text: expect.stringContaining('codex') as unknown }],
    })
    expect(await mcp.callTool({ name: 'limit_list', arguments: {} })).toMatchObject({
      content: [{ text: expect.stringContaining('checkedAt') as unknown }],
    })
    const saved = await mcp.callTool({
      name: 'preference_update',
      arguments: { title: 'Preview', body: 'Use the repo preview', loadOnStartup: false },
    })
    expect(saved).not.toHaveProperty('isError')
    const preference = JSON.parse((saved.content as { text: string }[])[0]?.text ?? '{}') as { id: number }
    expect(await mcp.callTool({ name: 'preference_get', arguments: { id: preference.id } })).toMatchObject({ content: saved.content })
    const missing = preference.id + 1
    expect(await mcp.callTool({ name: 'preference_get', arguments: { id: missing } })).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: `preference ${missing} not found` }],
    })
    expect(await mcp.callTool({ name: 'preference_list', arguments: {} })).toMatchObject({
      content: [{ text: expect.stringContaining('Preview') as unknown }],
    })
    expect(await mcp.callTool({ name: 'preference_search', arguments: { query: 'REPO preview' } })).toMatchObject({
      content: [{ text: expect.stringContaining('Use the repo preview') as unknown }],
    })
    const repo = await temporaryRepo()
    expect(await mcp.callTool({ name: 'notes_update', arguments: { repo, body: 'Repo overview' } })).not.toHaveProperty('isError')
    expect(await mcp.callTool({ name: 'notes_read', arguments: { repo } })).toMatchObject({
      content: [{ text: expect.stringContaining('Repo overview') as unknown }],
    })
    expect(await mcp.callTool({ name: 'notes_read', arguments: {} })).toMatchObject({
      content: [{ text: expect.stringContaining('updatedAt') as unknown }],
    })
    const found = await mcp.callTool({ name: 'history_search', arguments: { words: 'Hello' } })
    const hits = JSON.parse((found.content as { text: string }[])[0]?.text ?? '[]') as { ref: string }[]
    const firstHit = hits[0]
    expect(firstHit).toBeDefined()
    if (!firstHit) throw new Error('Expected at least one history hit')
    expect(await mcp.callTool({ name: 'history_read', arguments: { ref: firstHit.ref } })).toMatchObject({
      content: [{ text: expect.stringContaining('Hello') as unknown }],
    })
    const scheduled = await mcp.callTool({
      name: 'follow_up_create',
      arguments: { due_at: '2099-01-01T00:00:00Z', prompt: 'Check the task again' },
    })
    const timer = JSON.parse((scheduled.content as { text: string }[])[0]?.text ?? '{}') as { id: string }
    expect(timer.id).toBeTruthy()
    expect(await mcp.callTool({ name: 'follow_up_cancel', arguments: { id: timer.id } })).toMatchObject({
      content: [{ text: expect.stringContaining('cancelled') as unknown }],
    })
    const task = JSON.parse((created.content as { text: string }[])[0]?.text ?? '{}') as { id: string }
    expect(
      await mcp.callTool({
        name: 'worker_start',
        arguments: {
          task_id: task.id,
          engine: 'claude',
          title: 'Add notes',
          why: 'Notes',
          task: 'Add notes',
          check: 'Read them',
          model: 'opus',
        },
      }),
    ).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('choose an effort for Claude opus') as unknown }] })
    expect(
      await mcp.callTool({ name: 'task_update', arguments: { task_id: task.id, status: 'completed', how_to_try: 'Read them' } }),
    ).toMatchObject({
      content: [{ text: expect.stringContaining('"status": "completed"') as unknown }],
    })
    expect(
      await mcp.callTool({
        name: 'worker_start',
        arguments: {
          task_id: task.id,
          engine: 'claude',
          title: 'More notes',
          why: 'Notes',
          task: 'More notes',
          check: 'Read them',
          model: 'haiku',
        },
      }),
    ).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('is completed; reopen it first') as unknown }] })
    expect(await mcp.callTool({ name: 'worker_list', arguments: {} })).toMatchObject({
      content: [{ type: 'text', text: expect.stringContaining('"workers": []') as unknown }],
    })
    await mcp.close()
  })

  it('refuses the local API without its token', async () => {
    const moxy = await start()
    await expect(new MoxyClient(`http://127.0.0.1:${moxy.webPort}`, 'wrong').conversation()).rejects.toThrow('No Tailscale identity')
  })

  it('returns structured worktree summaries through the worker changes route', async () => {
    const moxy = await start()
    const root = await temporaryRepo()
    const baseCommit = (await execOk(exec, ['git', '-C', root, 'rev-parse', 'HEAD'])).trim()
    const id = 'diff-test'
    new WorkerStore(moxy.database).create(
      {
        id,
        taskId: null,
        title: 'Inspect changes',
        why: 'Why',
        engine: 'claude',
        folder: root,
        cwd: root,
        model: null,
        effort: null,
        repo: { root, branch: 'main', base: 'main', baseCommit },
      },
      'Inspect changes',
    )
    await writeFile(join(root, 'résumé.txt'), 'first\nsecond\n')
    const token = await readFile(moxy.paths.webToken, 'utf8')
    const response = await fetch(`http://127.0.0.1:${moxy.webPort}/api/workers/${id}/changes`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(response.ok).toBe(true)
    const changes = (await response.json()) as WorkerChanges
    expect(changes.diff?.files).toEqual([{ path: 'résumé.txt', status: 'added', added: 2, removed: 0, binary: false, skipped: null }])
  })
})
