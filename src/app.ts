import { mkdir } from 'node:fs/promises'
import { hostname } from 'node:os'

import type { Engine } from './contracts/engines.js'
import { Database } from './db/database.js'
import { MOXY_SCHEMA } from './db/schema.js'
import type { EngineAdapters } from './engines/adapters/adapter.js'
import { canRunOrchestrator, ORCHESTRATOR_SESSION_PREFIX, startEngineAdapters } from './engines/adapters/registry.js'
import { CliLimitReaders } from './engines/limits/readers.js'
import type { LimitReaders } from './engines/limits/readers.js'
import { Limits } from './engines/limits/service.js'
import { ModelCatalog } from './engines/models.js'
import { isEngineInstalled } from './engines/specs.js'
import { DEFAULT_MCP_PORT, startMcpServer } from './mcp/server.js'
import { ConversationHistory } from './memory/history.js'
import { Memory } from './memory/memory.js'
import { ProjectNotes } from './memory/notes.js'
import { handoffContext } from './orchestrator/context.js'
import { FollowUps } from './orchestrator/follow-ups.js'
import { OrchestratorLoop } from './orchestrator/loop.js'
import { orchestratorPrompt } from './orchestrator/prompt.js'
import { Orchestrator } from './orchestrator/service.js'
import { ConversationStore } from './orchestrator/store.js'
import { KeepAwake } from './platform/keep-awake.js'
import { PushNotifier } from './platform/push.js'
import type { PushSender } from './platform/push.js'
import { tailscaleOwner } from './platform/tailscale.js'
import { protectedFolders } from './repos/folders.js'
import { knownRepos } from './repos/known.js'
import { Merger } from './repos/merge.js'
import { Worktrees } from './repos/worktrees.js'
import { loadConfig } from './shared/config.js'
import { errorText } from './shared/errors.js'
import { loadOrCreateToken } from './shared/files.js'
import { fileLog } from './shared/log.js'
import type { Log } from './shared/log.js'
import { moxyPaths } from './shared/paths.js'
import type { MoxyPaths } from './shared/paths.js'
import { Settings } from './shared/settings.js'
import { MOXY_VERSION } from './shared/version.js'
import { Tasks } from './tasks/service.js'
import { TaskStore } from './tasks/store.js'
import { DEFAULT_WEB_PORT, startWebServer } from './web/server.js'
import { DEFAULT_STATIC_DIR } from './web/static.js'
import { Workers } from './workers/service.js'
import { WorkerStore } from './workers/store.js'

const ORCHESTRATOR_TURN_TIMEOUT_MS = 60 * 60_000

export type MoxyOptions = {
  home?: string
  mcpPort?: number
  webPort?: number
  workspace?: string
  adapters?: EngineAdapters
  adapterPort?: number
  adapterCli?: string
  orchestratorTimeoutMs?: number
  tailscaleOwner?: () => Promise<string | null>
  staticDir?: string
  log?: Log
  limitReaders?: LimitReaders
  models?: Pick<ModelCatalog, 'get'>
  pushSender?: PushSender
  orchestratorAvailable?: (engine: Engine) => boolean
  keepAwake?: Pick<KeepAwake, 'set' | 'release'>
}

export type Moxy = {
  paths: MoxyPaths
  database: Database
  workers: Workers
  tasks: Tasks
  orchestrator: Orchestrator
  conversation: ConversationStore
  loop: OrchestratorLoop
  limits: Limits
  push: PushNotifier
  followUps: FollowUps
  memory: Memory
  notes: ProjectNotes
  history: ConversationHistory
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
    const orchestrator = new Orchestrator(conversation)
    let loop: OrchestratorLoop | null = null
    const memory = new Memory(database)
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

    const workers = new Workers({
      store: new WorkerStore(database, conversation),
      adapters: adaptersProxy,
      worktrees,
      protectedFolders: protectedFolders(paths.home),
      isInstalled: isEngineInstalled,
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
      merger: new Merger(),
      onCompleted: task => {
        void push
          .ready(task)
          .then(report => {
            if (report.failed) log(`push: ${report.failed} of ${report.attempted} notifications failed`)
          })
          .catch((error: unknown) => log(`push failed: ${errorText(error)}`))
      },
    })

    const reconcile = async (runtime: EngineAdapters) => {
      activeAdapters = runtime
      const interruptedOrchestrator = conversation.interruptRunningTurn('Moxy restarted during this turn')
      if (interruptedOrchestrator)
        log(`marked orchestrator turn ${interruptedOrchestrator.id} interrupted; its messages will be delivered again`)
      await runtime.reconcileSessions(ORCHESTRATOR_SESSION_PREFIX)
      for (const merge of tasks.reconcile()) log(`merge of ${merge.branch} into ${merge.repoRoot} was interrupted`)
      const { interruptedTurns, orphanedSessions } = await workers.reconcile()
      if (interruptedTurns.length) log(`marked ${interruptedTurns.length} interrupted worker turn(s)`)
      if (orphanedSessions.length) log(`stopped ${orphanedSessions.length} session(s) with no running worker turn`)
    }

    if (options.adapters) {
      const provided = options.adapters
      await reconcile(provided)
      undo.push(() => provided.stop())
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

    const mcpToken = await loadOrCreateToken(paths.mcpToken)
    const mcp = await startMcpServer({
      tools: { workers, tasks, limits, models, followUps, memory, notes, history, orchestrator },
      token: mcpToken,
      port: options.mcpPort ?? DEFAULT_MCP_PORT,
      version: MOXY_VERSION,
    })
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
      timeoutMs: options.orchestratorTimeoutMs ?? ORCHESTRATOR_TURN_TIMEOUT_MS,
      log,
      seed: turnId =>
        handoffContext(
          { tasks: tasks.list(), conversation: conversation.conversation(), memory: memory.read(), notes: notes.list() },
          turnId,
        ),
      instructions: () => {
        const instructions = memory.read().instructions
        return instructions ? `[User standing instructions]\n${instructions}` : ''
      },
      limits: () => limits.snapshot(),
      available: options.orchestratorAvailable ?? canRunOrchestrator,
      onTurnEnded: turn => {
        limits.afterTurn(turn.engine)
        log(`orchestrator turn ${turn.id} ${turn.status}${turn.error ? `: ${turn.error}` : ''}`)
      },
    })
    loop = activeLoop
    undo.push(() => activeLoop.close())

    const web = await startWebServer({
      orchestrator,
      loop: activeLoop,
      tasks,
      workers,
      changes: database,
      allowedLogins: config.allowedLogins,
      token: await loadOrCreateToken(paths.webToken),
      port: options.webPort ?? DEFAULT_WEB_PORT,
      host: hostname(),
      staticDir: options.staticDir ?? DEFAULT_STATIC_DIR,
      uploadsDir: paths.uploads,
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
    const workRunning = database.prepare(
      `SELECT EXISTS (SELECT 1 FROM worker_turns WHERE status = 'in_progress') OR EXISTS (SELECT 1 FROM orchestrator_turns WHERE status = 'in_progress') AS running`,
    )
    const stopFollowingWork = database.onChange(() => keepAwake.set(Number(workRunning.get()?.running) === 1))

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
        workers.interruptAll()
        const mcpClosed = mcp.close()
        await adaptersProxy.stop()
        await Promise.all([webClosed, orchestratorClosed, mcpClosed, workers.idle(), limitsClosed, pushClosed])
        database.close()
      })().finally(markStopped))
    return {
      paths,
      database,
      workers,
      tasks,
      orchestrator,
      conversation,
      loop: activeLoop,
      limits,
      push,
      followUps,
      memory,
      notes,
      history,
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
