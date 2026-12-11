import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { ConversationStore } from '../orchestrator/store.js'
import { Worktrees } from '../repos/worktrees.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import type { FakeAdapterOptions } from '../testing/fake-adapter.js'
import { silentLog, temporaryHome } from '../testing/harness.js'
import { UsageRecorder } from '../usage/recorder.js'
import { UsageStore } from '../usage/store.js'
import { Workers } from './service.js'
import type { WorkersOptions } from './service.js'
import { WorkerStore } from './store.js'

export async function setup(
  options: {
    isInstalled?: WorkersOptions['isInstalled']
    worktrees?: Worktrees
    recordUsage?: boolean
    redirect?: { stepWaitMs: number; settleMs: number }
    adapterOptions?: FakeAdapterOptions
  } = {},
) {
  const home = await temporaryHome()
  const databasePath = join(home, 'moxy.db')
  const protectedFolder = join(home, 'protected')
  const adapter = new FakeAdapter(options.adapterOptions)
  let database = Database.open(databasePath, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const ended: string[] = []
  const workersOn = (db: Database) =>
    new Workers({
      store: new WorkerStore(db, new ConversationStore(db)),
      adapters: adapter,
      worktrees: options.worktrees ?? new Worktrees(),
      protectedFolders: [protectedFolder],
      isInstalled: options.isInstalled ?? (() => true),
      ...(options.recordUsage ? { usage: new UsageRecorder(new UsageStore(db), home) } : {}),
      ...(options.redirect ? { redirectStepWaitMs: options.redirect.stepWaitMs, redirectSettleMs: options.redirect.settleMs } : {}),
      log: silentLog,
      onTurnEnded: (worker, turn) => ended.push(`${worker.id}:${turn.number}:${turn.status}`),
    })
  return {
    ended,
    home,
    adapter,
    protectedFolder,
    workers: workersOn(database),
    database: () => database,
    conversation: () => new ConversationStore(database),
    store: () => new WorkerStore(database),
    restart: () => {
      database.close()
      database = Database.open(databasePath, MOXY_SCHEMA)
      return workersOn(database)
    },
  }
}
