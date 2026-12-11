import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, it } from 'vitest'

import type { Moxy } from '../app.js'
import type { ComposerMenu } from '../contracts/mentions.js'
import { renderUserMessage } from '../orchestrator/inbox.js'
import { Projects } from '../recall/projects.js'
import { temporaryHome, temporaryRepo } from '../testing/harness.js'
import { startTestMoxy, webCall as call, webJson as json } from '../testing/test-moxy.js'

const post = (moxy: Moxy, body: unknown) => call(moxy, '/api/messages', { method: 'POST', body })

function inboxText(moxy: Moxy): string {
  const user = moxy.conversation.conversation().find(entry => entry.role === 'user')
  if (!user) throw new Error('Expected a user message')
  return renderUserMessage(user)
}

it('lists skills and mentions without projects, workers, notes or files', async () => {
  const moxy = await startTestMoxy()
  const repo = await temporaryRepo()
  const task = await moxy.tasks.create({ title: 'Fix login', folder: repo })
  new Projects(moxy.database).create({ name: 'Secret project', purpose: 'Hidden', repos: [repo] })
  const menu = await json<ComposerMenu>(call(moxy, '/api/menu'))
  expect(menu.skills.map(skill => skill.name)).toContain('manage-notes')
  expect(menu.mentions).toEqual([
    { kind: 'task', id: task.id, label: 'Fix login' },
    { kind: 'repo', id: repo, label: 'repo' },
    { kind: 'engine', id: 'codex', label: 'codex' },
    { kind: 'engine', id: 'claude', label: 'claude' },
    { kind: 'engine', id: 'agy', label: 'agy' },
  ])
  expect(JSON.stringify(menu)).not.toContain('Secret project')
})

it('offers an absolute path to a git folder as a repo and counts it as known once sent', async () => {
  const moxy = await startTestMoxy()
  const repo = await temporaryRepo()
  const plain = join(await temporaryHome(), 'plain')
  await mkdir(plain)
  const reposOf = async (path?: string) =>
    (await json<ComposerMenu>(call(moxy, `/api/menu${path ? `?path=${encodeURIComponent(path)}` : ''}`))).mentions.filter(
      mention => mention.kind === 'repo',
    )
  expect(await reposOf()).toEqual([])
  expect(await reposOf(plain)).toEqual([])
  expect(await reposOf(repo)).toEqual([{ kind: 'repo', id: repo, label: 'repo' }])
  expect((await post(moxy, { text: 'look', mentions: [{ kind: 'repo', id: plain }] })).status).toBe(400)
  expect((await post(moxy, { text: 'look', mentions: [{ kind: 'repo', id: repo }] })).status).toBe(200)
  expect(await reposOf()).toEqual([{ kind: 'repo', id: repo, label: 'repo' }])
})

it('delivers only ids to the orchestrator and stores the references with the message', async () => {
  const moxy = await startTestMoxy()
  const repo = await temporaryRepo()
  const task = await moxy.tasks.create({ title: 'Fix login', folder: repo })
  const sent = await post(moxy, {
    text: 'Use this, see /etc/hosts',
    mentions: [
      { kind: 'skill', id: 'manage-notes' },
      { kind: 'task', id: task.id },
      { kind: 'task', id: task.id },
      { kind: 'repo', id: repo },
      { kind: 'engine', id: 'codex' },
    ],
  })
  expect(sent.status).toBe(200)
  const text = inboxText(moxy)
  expect(text).toContain('Use this, see /etc/hosts')
  expect(text).toMatch(/Skills: \/manage-notes \(.+SKILL\.md\)/)
  expect(text).toContain(`Mentioned: @task:${task.id} "Fix login" @repo:${repo} @engine:codex`)
  const user = moxy.conversation.conversation().find(entry => entry.role === 'user')
  expect(user).toMatchObject({
    skills: [{ name: 'manage-notes' }],
    mentions: [
      { kind: 'task', id: task.id, label: 'Fix login' },
      { kind: 'repo', id: repo },
      { kind: 'engine', id: 'codex' },
    ],
  })
})

it('treats a leading /name as a skill and every other /path as plain text', async () => {
  const moxy = await startTestMoxy()
  expect((await post(moxy, { text: 'check /etc/hosts and the /api/menu route, also /nonexistent' })).status).toBe(200)
  expect(inboxText(moxy)).toBe('check /etc/hosts and the /api/menu route, also /nonexistent')
  expect((await post(moxy, { text: '/manage-notes tidy up', id: 'second' })).status).toBe(200)
  const last = moxy.conversation.conversation().findLast(entry => entry.role === 'user')
  expect(last).toMatchObject({ text: '/manage-notes tidy up', skills: [{ name: 'manage-notes' }] })
})

it('answers an unknown skill with "No skill called X" and does not send it', async () => {
  const moxy = await startTestMoxy()
  const response = await post(moxy, { text: '/nonexistent do it' })
  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'No skill called nonexistent' })
  expect(moxy.conversation.conversation()).toEqual([])
})

it('rejects mentions of projects, unknown tasks and unlisted engines', async () => {
  const moxy = await startTestMoxy()
  expect((await post(moxy, { text: 'hi', mentions: [{ kind: 'project', id: '1' }] })).status).toBe(400)
  expect((await post(moxy, { text: 'hi', mentions: [{ kind: 'skill', id: 'nope' }] })).status).toBe(400)
  expect((await post(moxy, { text: 'hi', mentions: [{ kind: 'task', id: 'nope' }] })).status).toBe(400)
  expect((await post(moxy, { text: 'hi', mentions: [{ kind: 'engine', id: 'gpt' }] })).status).toBe(400)
  expect(moxy.conversation.conversation()).toEqual([])
})
