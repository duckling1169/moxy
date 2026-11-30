import { readFile, realpath } from 'node:fs/promises'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { z } from 'zod'

import { storedRepoRoots } from './db/repo-roots.js'
import { DEFAULT_MCP_PORT } from './mcp/server.js'
import { knownRepos } from './repos/known.js'
import { pruneRepo } from './repos/prune.js'
import { configuredRepoFolders, readConfigFile } from './shared/config.js'
import { errorText } from './shared/errors.js'
import { exec } from './shared/exec.js'
import type { Log } from './shared/log.js'
import { moxyPaths } from './shared/paths.js'
import type { MoxyPaths } from './shared/paths.js'
import { MoxyClient } from './web/client.js'
import { DEFAULT_WEB_PORT } from './web/server.js'

const NoteRepos = z.array(z.object({ repo: z.string() }))

async function liveNoteRepos(path: string): Promise<string[]> {
  const token = (await readFile(path, 'utf8')).trim()
  const client = new Client({ name: 'moxy-prune', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${DEFAULT_MCP_PORT}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  try {
    await client.connect(transport)
    const reply = await client.callTool({ name: 'notes_read', arguments: {} })
    const content = Array.isArray(reply.content) ? (reply.content[0] as { type?: string; text?: string } | undefined) : undefined
    if (reply.isError || content?.type !== 'text' || content.text === undefined) throw new Error('could not list project notes')
    return NoteRepos.parse(JSON.parse(content.text)).map(note => note.repo)
  } finally {
    await client.close()
  }
}

async function liveRepoRoots(paths: MoxyPaths, log: Log): Promise<string[]> {
  const token = (await readFile(paths.webToken, 'utf8')).trim()
  const client = new MoxyClient(`http://127.0.0.1:${DEFAULT_WEB_PORT}`, token)
  const [roots, notes] = await Promise.all([
    client.repoRoots(),
    liveNoteRepos(paths.mcpToken).catch((error: unknown) => {
      log(`Could not list repos from project notes: ${errorText(error)}`)
      return []
    }),
  ])
  return [...roots, ...notes]
}

export async function pruneCommand(home: string, args: string[], log: Log = console.log): Promise<void> {
  const apply = args.length === 1 && args[0] === '--apply'
  if (args.length && !apply) throw new Error('usage: moxy prune [--apply]')
  const paths = moxyPaths(home)
  const folders = configuredRepoFolders(await readConfigFile(paths.config), paths.config)
  const [configured, stored] = await Promise.all([knownRepos(folders), storedRepoRoots(paths.database) ?? liveRepoRoots(paths, log)])
  const roots = await Promise.all([...configured, ...stored].map(root => realpath(root).catch(() => root)))
  log(apply ? 'Pruning merged Moxy branches and worktrees' : 'Dry run. Use --apply to remove eligible branches and worktrees.')
  if (!roots.length) log('Moxy has no known repositories.')
  for (const root of [...new Set(roots)].sort()) {
    log(root)
    for (const line of await pruneRepo(exec, root, apply)) log(`  ${line}`)
  }
}
