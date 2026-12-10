import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { exec, execOk } from '../shared/exec.js'
import { temporaryRepo } from '../testing/harness.js'
import { sessionName } from './service.js'
import { setup } from './service-fixture.js'

it('records empty delivery and only the main checkout paths changed during this turn', async () => {
  const { adapter, workers, restart } = await setup()
  const folder = await temporaryRepo()
  await writeFile(join(folder, 'old.txt'), 'existing')
  await writeFile(join(folder, 'README.md'), 'existing')
  const worker = await workers.start({ folder, engine: 'codex', prompt: 'Add the feature' })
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
})

it('fails a follow-up on a different branch without sending the prompt', async () => {
  const { workers, adapter } = await setup()
  const worker = await workers.start({ folder: await temporaryRepo(), engine: 'codex', prompt: 'Review' })
  const key = sessionName(worker.id)
  await adapter.turnStarted(key)
  adapter.answer(key)
  await workers.settled(worker.id)
  await execOk(exec, ['git', '-C', worker.cwd, 'switch', '-c', 'elsewhere'])
  await workers.message(worker.id, 'Continue')
  await workers.settled(worker.id)
  expect(adapter.prompts()).toHaveLength(1)
  expect((await workers.result(worker.id)).turns[1]).toMatchObject({
    status: 'failed', error: expect.stringContaining(String(worker.repo?.branch)),
  })
})
