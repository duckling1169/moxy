import { mkdir } from 'node:fs/promises'
import { hostname } from 'node:os'

import type { MoxyOptions } from './app-options.js'
import type { Engine } from './contracts/engines.js'
import { Database } from './db/database.js'
import { MOXY_SCHEMA } from './db/schema.js'
import type { EngineAdapters } from './engines/adapters/adapter.js'
import { canRunOrchestrator, ORCHESTRATOR_SESSION_PREFIX, startEngineAdapters } from './engines/adapters/registry.js'
import { CliLimitReaders } from './engines/limits/readers.js'
import { Limits } from './engines/limits/service.js'
import { ModelCatalog } from './engines/models.js'
import { isEngineInstalled } from './engines/specs.js'
import { LearnService } from './learn/service.js'
import { LearnStore } from './learn/store.js'
import { DEFAULT_MCP_PORT, startMcpServer } from './mcp/server.js'
import { ConversationHistory } from './memory/history.js'
import { Memory } from './memory/memory.js'
import { ProjectNotes } from './memory/notes.js'
import { Preferences } from './memory/preferences.js'
import { handoffContext } from './orchestrator/context.js'
import { FollowUps } from './orchestrator/follow-ups.js'
import { OrchestratorLoop } from './orchestrator/loop.js'
import { orchestratorPrompt } from './orchestrator/prompt.js'
import { Orchestrator } from './orchestrator/service.js'
import { ConversationStore } from './orchestrator/store.js'
import { followWork, KeepAwake } from './platform/keep-awake.js'
import { PushNotifier } from './platform/push.js'
import { createRestarter } from './platform/restart.js'
import { openRestartRecord } from './platform/restart-record.js'
import type { Restarter } from './platform/restart.js'
import { tailscaleOwner } from './platform/tailscale.js'
import { protectedFolders } from './repos/folders.js'
import { knownRepos } from './repos/known.js'
import { Merger } from './repos/merge.js'
import { Worktrees } from './repos/worktrees.js'
import { loadConfig } from './shared/config.js'
import { errorText } from './shared/errors.js'
import { loadOrCreateToken } from './shared/files.js'
import { fileLog } from './shared/log.js'
import { moxyPaths, type MoxyPaths } from './shared/paths.js'
import { Settings } from './shared/settings.js'
import { MOXY_VERSION } from './shared/version.js'
import { Tasks } from './tasks/service.js'
import { TaskStore } from './tasks/store.js'
import { DEFAULT_WEB_PORT, startWebServer } from './web/server.js'
import { DEFAULT_STATIC_DIR } from './web/static.js'
import { Uploads } from './web/uploads.js'
import { Workers } from './workers/service.js'
import { UsageRecorder } from './usage/recorder.js'
import { UsageStore } from './usage/store.js'
import { WorkerStore } from './workers/store.js'

const ORCHESTRATOR_TURN_TIMEOUT_MS = 60 * 60_000

export type Moxy = {
  paths: MoxyPaths
  database: Database
  workers: Workers
  tasks: Tasks
  learn: LearnService
  orchestrator: Orchestrator
  conversation: ConversationStore
  loop: OrchestratorLoop
  limits: Limits
  push: PushNotifier
  followUps: FollowUps
  notes: ProjectNotes
  history: ConversationHistory
  usage: UsageStore
  restart: Restarter
  mcpPort: number
  webPort: number
  stop(): Promise<void>
  stopped: Promise<void>
}

export async function startMoxy(options: MoxyOptions = {}): Promise<Moxy> {
  const paths = moxyPaths(options.home)
  const log = options.log ?? fileLog(paths.moxyLog)
  const config = await loadConfig(paths.config, options.tailscaleOwner ?? (() => tailscaleOwner()))
  const database = Database.open(paths.database, MOXY_SCHEMA)
  const undo: (() => Promise<void> | void)[] = [() => database.close()]
  const unwind = async () => {
    for (const step of undo.splice(0).reverse()) await step()
  }
  try {
    const push = await PushNotifier.open({ path: paths.push, allowedLogins: () => config.allowedLogins, sender: options.pushSender })
    undo.push(() => push.close())
    const limits = await Limits.open({ path: paths.limits, readers: options.limitReaders ?? new CliLimitReaders() })
    undo.push(() => limits.close())
    const settings = new Settings(paths.config, { limitsRefreshMinutes: config.limitsRefreshMinutes })
    const models = options.models ?? new ModelCatalog()
    settings.on('change', value => limits.startTimer(value.limitsRefreshMinutes * 60_000))

    const conversation = new ConversationStore(database)
    const uploads = new Uploads(paths.uploads)
    const orchestrator = new Orchestrator(conversation, (input, attach) => uploads.importImage(input, attach))
    let loop: OrchestratorLoop | null = null
    const memory = new Memory(database)
    const preferences = new Preferences(database)
    const history = new ConversationHistory(database)
    const followUps = new FollowUps(database, { wake: () => loop?.wake(), onError: error => log(`follow-up failed: ${errorText(error)}`) })
    undo.push(() => followUps.close())
    const worktrees = new Worktrees()
    const notes = new ProjectNotes(database, worktrees)
    let activeAdapters: EngineAdapters | null = options.adapters ?? null
    const adaptersProxy: EngineAdapters = {
      forEngine: engine => {
        if (!activeAdapters) throw new Error('engine adapters are not ready')
        return activeAdapters.forEngine(engine)
      },
      reconcileSessions: prefix => activeAdapters?.reconcileSessions(prefix) ?? Promise.resolve([]),
      stop: () => activeAdapters?.stop() ?? Promise.resolve(),
    }

    const usageStore = new UsageStore(database)
    const usage = new UsageRecorder(usageStore)
    const workers = new Workers({
      store: new WorkerStore(database, conversation),
      usage,
      adapters: adaptersProxy,
      worktrees,
      protectedFolders: protectedFolders(paths.home),
      isInstalled: options.engineInstalled ?? isEngineInstalled,
      log,
      onTurnEnded: (worker, turn) => {
        limits.afterTurn(worker.engine)
        log(`worker ${worker.id} turn ${turn.number} ${turn.status}`)
        loop?.wake()
      },
    })
    undo.push(() => workers.idle())
    const tasks = new Tasks({
      store: new TaskStore(database),
      workers,
      worktrees,
      merger: new Merger(undefined, log),
      onCompleted: task =>
        void push
          .ready(task)
          .then(r => (r.failed ? log(`push: ${r.failed} of ${r.attempted} notifications failed`) : undefined))
          .catch((error: unknown) => log(`push failed: ${errorText(error)}`)),
    })

    let stopMoxy = () => Promise.resolve()
    const record = await openRestartRecord(paths.restartRequest, conversation)
    const restart = createRestarter(database, { launcher: options.restartLauncher, stop: () => stopMoxy(), record, log })
    const mcpToken = await loadOrCreateToken(paths.mcpToken)
    const timeoutMs = options.orchestratorTimeoutMs ?? ORCHESTRATOR_TURN_TIMEOUT_MS
    const available = options.orchestratorAvailable ?? canRunOrchestrator
    const recordTurnEnd = (label: string, turn: { id: number; engine: Engine; status: string; error: string | null }) => {
      limits.afterTurn(turn.engine)
      log(`${label} turn ${turn.id} ${turn.status}${turn.error ? `: ${turn.error}` : ''}`)
    }
    let mcpPort = options.mcpPort ?? DEFAULT_MCP_PORT
    await mkdir(paths.learnWorkspace, { recursive: true })
    const learn = new LearnService({
      store: new LearnStore(database),
      adapters: adaptersProxy,
      mcp: () => ({ url: `http://127.0.0.1:${mcpPort}/mcp/learn`, token: mcpToken }),
      cwd: paths.learnWorkspace,
      modelChoice: () => orchestrator.state(),
      configureModel: choice => orchestrator.configure(choice),
      timeoutMs,
      log,
      limits: () => limits.snapshot(),
      available,
      onTurnEnded: turn => recordTurnEnd('learn', turn),
    })
    undo.push(() => learn.close())

    const reconcile = async (runtime: EngineAdapters) => {
      activeAdapters = runtime
      const interrupted = conversation.interruptRunningTurn('Moxy restarted during this turn')
      if (interrupted) log(`marked orchestrator turn ${interrupted.id} interrupted; its messages will be delivered again`)
      await runtime.reconcileSessions(ORCHESTRATOR_SESSION_PREFIX)
      for (const merge of tasks.reconcile()) log(`merge of ${merge.branch} into ${merge.repoRoot} was interrupted`)
      for (const [kind, r] of [
        ['worker', await workers.reconcile()],
        ['learn', await learn.reconcile()],
      ] as const) {
        if (r.interruptedTurns.length) log(`marked ${r.interruptedTurns.length} interrupted ${kind} turn(s)`)
        if (r.orphanedSessions.length) log(`stopped ${r.orphanedSessions.length} ${kind} session(s) with no running turn`)
      }
    }

    if (options.adapters) {
      await reconcile(options.adapters)
      undo.push(() => options.adapters?.stop())
    } else {
      const runtime = await startEngineAdapters({
        home: paths.home,
        ...(options.adapterPort !== undefined ? { port: options.adapterPort } : {}),
        ...(options.adapterCli !== undefined ? { cliPath: options.adapterCli } : {}),
        log,
        onReconcile: reconcile,
      })
      activeAdapters = runtime
      undo.push(() => runtime.stop())
    }

    const mcp = await startMcpServer({
      tools: { orchestrator, workers, tasks, limits, models, followUps, memory, preferences, notes, history, usage: usageStore, restart },
      learn,
      token: mcpToken,
      port: mcpPort,
      version: MOXY_VERSION,
    })
    mcpPort = mcp.port
    undo.push(() => mcp.close())

    const workspace = options.workspace ?? paths.orchestratorWorkspace
    await mkdir(workspace, { recursive: true })
    const activeLoop = new OrchestratorLoop({
      conversation,
      adapters: adaptersProxy,
      mcp: { url: `http://127.0.0.1:${mcp.port}/mcp`, token: mcpToken },
      cwd: workspace,
      systemPrompt: async engine =>
        orchestratorPrompt({ machine: hostname(), engine, repoFolders: config.repoFolders, repos: await knownRepos(config.repoFolders) }),
      timeoutMs,
      log,
      seed: turnId =>
        handoffContext(
          { tasks: tasks.list(), conversation: conversation.conversation(), preferences: preferences.all(), notes: notes.list() },
          turnId,
        ),
      instructions: () => (memory.read().instructions ? `[User standing instructions]\n${memory.read().instructions}` : ''),
      limits: () => limits.snapshot(),
      available,
      usage,
      onTurnEnded: turn => recordTurnEnd('orchestrator', turn),
    })
    loop = activeLoop
    undo.push(() => activeLoop.close())

    const web = await startWebServer({
      orchestrator,
      loop: activeLoop,
      tasks,
      workers,
      learn,
      changes: database,
      allowedLogins: config.allowedLogins,
      testOrPreviewTailscalePeerLookup: options.testOrPreviewTailscalePeerLookup,
      token: await loadOrCreateToken(paths.webToken),
      port: options.webPort ?? DEFAULT_WEB_PORT,
      host: hostname(),
      staticDir: options.staticDir ?? DEFAULT_STATIC_DIR,
      uploads,
      limits,
      models,
      settings,
      push,
      shutdown: () => void stop().catch((error: unknown) => log(`stop failed: ${errorText(error)}`)),
    })
    if (config.allowedLogins.length === 0) log(`no Tailscale login is allowed yet; add one to allowedLogins in ${paths.config}`)
    undo.push(() => web.close())
    log(`Moxy on 127.0.0.1:${web.port}, MCP on 127.0.0.1:${mcp.port}`)
    activeLoop.wake()
    followUps.start()
    limits.startTimer(settings.current().limitsRefreshMinutes * 60_000)

    const keepAwake = options.keepAwake ?? new KeepAwake({ log })
    const stopFollowingWork = followWork(database, keepAwake)

    let markStopped = () => {}
    const stopped = new Promise<void>(resolve => (markStopped = resolve))
    let stopping: Promise<void> | null = null
    const stop = () =>
      (stopping ??= (async () => {
        log('stopping')
        stopFollowingWork()
        keepAwake.release()
        followUps.close()
        const limitsClosed = limits.close()
        const pushClosed = push.close()
        const webClosed = web.close()
        const orchestratorClosed = activeLoop.close().catch((error: unknown) => log(`orchestrator stop failed: ${errorText(error)}`))
        const learnClosed = learn.close().catch((error: unknown) => log(`learn stop failed: ${errorText(error)}`))
        workers.interruptAll()
        const mcpClosed = mcp.close()
        await adaptersProxy.stop()
        await Promise.all([webClosed, orchestratorClosed, learnClosed, mcpClosed, workers.idle(), limitsClosed, pushClosed])
        database.close()
      })().finally(markStopped))
    stopMoxy = stop
    return {
      paths,
      database,
      workers,
      tasks,
      learn,
      orchestrator,
      conversation,
      loop: activeLoop,
      limits,
      push,
      followUps,
      notes,
      history,
      usage: usageStore,
      restart,
      mcpPort: mcp.port,
      webPort: web.port,
      stop,
      stopped,
    }
  } catch (error) {
    await unwind()
    throw error
  }
}
