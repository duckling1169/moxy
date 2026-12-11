import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { exec, execOk } from '../shared/exec.js'
import { brief, temporaryRepo } from '../testing/harness.js'
import { sessionName } from './service.js'
import { setup } from './service-fixture.js'

it('records empty delivery and only the main checkout paths changed during this turn', async () => {
  const { adapter, workers, restart, conversation } = await setup()
  const folder = await temporaryRepo()
  await writeFile(join(folder, 'old.txt'), 'existing')
  await writeFile(join(folder, 'README.md'), 'existing')
  const worker = await workers.start({ folder, engine: 'codex', ...brief('Add the feature') })
  const key = sessionName(worker.id)
  await adapter.turnStarted(key)
  await writeFile(join(folder, 'new.txt'), 'misplaced')
  await writeFile(join(folder, 'README.md'), 'changed again')
  adapter.answer(key, { output: 'Done' })
  await workers.settled(worker.id)
  const result = await restart().result(worker.id)
  expect(result.turns[0]?.diagnostics?.warnings).toEqual([
    'no changes in worktree',
    'Uncommitted changes in the main checkout during this turn: README.md, new.txt',
  ])
  expect(conversation().beginTurn()?.items[0]?.body).toMatchObject({ warnings: result.turns[0]?.diagnostics?.warnings })
})

it.each(['branch', 'folder'])('fails a follow-up with the wrong %s without sending the prompt', async mismatch => {
  const { workers, adapter, database } = await setup()
  const worker = await workers.start({ folder: await temporaryRepo(), engine: 'codex', ...brief('Review') })
  const key = sessionName(worker.id)
  await adapter.turnStarted(key)
  adapter.answer(key)
  await workers.settled(worker.id)
  if (mismatch === 'branch') await execOk(exec, ['git', '-C', worker.cwd, 'switch', '-c', 'elsewhere'])
  else {
    const nested = join(worker.cwd, 'nested')
    await mkdir(nested)
    database().prepare('UPDATE workers SET cwd = ? WHERE id = ?').run(nested, worker.id)
  }
  await workers.message(worker.id, 'Continue')
  await workers.settled(worker.id)
  expect(adapter.prompts()).toHaveLength(1)
  const turn = (await workers.result(worker.id)).turns[1]
  expect(turn?.status).toBe('failed')
  expect(turn?.error).toContain(worker.repo?.branch)
})
