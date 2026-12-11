import { readFile, realpath } from 'node:fs/promises'

import { storedRepoRoots } from './db/repo-roots.js'
import { knownRepos } from './repos/known.js'
import { pruneRepo } from './repos/prune.js'
import { configuredRepoFolders, readConfigFile } from './shared/config.js'
import { exec } from './shared/exec.js'
import type { Log } from './shared/log.js'
import { moxyPaths } from './shared/paths.js'
import type { MoxyPaths } from './shared/paths.js'
import { MoxyClient } from './web/client.js'
import { DEFAULT_WEB_PORT } from './web/server.js'

async function liveRepoRoots(paths: MoxyPaths): Promise<string[]> {
  const token = (await readFile(paths.webToken, 'utf8')).trim()
  const client = new MoxyClient(`http://127.0.0.1:${DEFAULT_WEB_PORT}`, token)
  return client.repoRoots()
}

export async function pruneCommand(home: string, args: string[], log: Log = console.log): Promise<void> {
  const apply = args.length === 1 && args[0] === '--apply'
  if (args.length && !apply) throw new Error('usage: moxy prune [--apply]')
  const paths = moxyPaths(home)
  const folders = configuredRepoFolders(await readConfigFile(paths.config), paths.config)
  const [configured, stored] = await Promise.all([knownRepos(folders), storedRepoRoots(paths.database) ?? liveRepoRoots(paths)])
  const roots = await Promise.all([...configured, ...stored].map(root => realpath(root).catch(() => root)))
  log(apply ? 'Pruning merged Moxy branches and worktrees' : 'Dry run. Use --apply to remove eligible branches and worktrees.')
  if (!roots.length) log('Moxy has no known repositories.')
  for (const root of [...new Set(roots)].sort()) {
    log(root)
    for (const line of await pruneRepo(exec, root, apply)) log(`  ${line}`)
  }
}
