import { startMoxy } from '../../src/app.js'
import { KeepAwake } from '../../src/platform/keep-awake.js'
import { echoAdapter } from '../../src/testing/fake-adapter.js'

const [home, staticDir, port, login, message] = process.argv.slice(2)
if (!home || !staticDir || !port || !login) throw new Error('Missing recovery daemon arguments')

const moxy = await startMoxy({
  home,
  staticDir,
  webPort: Number(port),
  mcpPort: 0,
  adapters: echoAdapter(),
  tailscaleOwner: async () => login,
  testOrPreviewTailscalePeerLookup: async () => true,
  orchestratorAvailable: () => true,
  keepAwake: new KeepAwake({ command: null }),
  limitReaders: { claude: async () => [], codex: async () => [], agy: async () => [] },
  models: { get: async engine => ({ engine, models: [], error: null }) },
})
if (message) moxy.orchestrator.receiveUserMessage(message, 'recovery-test')
