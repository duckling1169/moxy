import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { expect, it } from 'vitest'

import { echoAdapter } from './testing/fake-adapter.js'
import { temporaryHome } from './testing/harness.js'
import { startTestMoxy } from './testing/test-moxy.js'

it('gives workers only the separately authorized audit tools', async () => {
  const adapter = echoAdapter()
  const moxy = await startTestMoxy({ adapters: adapter })
  const worker = await moxy.workers.start({
    folder: await temporaryHome(),
    engine: 'codex',
    title: 'Audit',
    why: 'Measure',
    task: 'Inspect',
    check: 'Check',
  })
  await moxy.workers.settled(worker.id)
  const endpoint = adapter.records.find(record => record.options.cwd === worker.cwd)?.options.mcp
  if (!endpoint) throw new Error('Expected worker MCP endpoint')
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint.url), {
      requestInit: { headers: { Authorization: `Bearer ${endpoint.token}` } },
    }),
  )
  expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(['context_list', 'rotation_list'])
  expect((await client.callTool({ name: 'context_list', arguments: { from: 'invalid', to: 'invalid' } })).isError).toBe(true)
  const response = await fetch(`http://127.0.0.1:${moxy.mcpPort}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${endpoint.token}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  expect(response.status).toBe(401)
  await client.close()
})
