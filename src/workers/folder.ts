import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import { protectedFolderOf } from '../repos/folders.js'

export async function workableFolder(asked: string, protectedFolders: readonly string[]): Promise<string> {
  const folder = await realpath(resolve(asked)).catch(() => {
    throw new Error(`folder not found: ${asked}`)
  })
  if (!(await stat(folder)).isDirectory()) throw new Error(`not a folder: ${asked}`)
  const guarded = protectedFolderOf(folder, protectedFolders)
  if (guarded) throw new Error(`refusing to run a worker in ${folder}: it is inside protected folder ${guarded}`)
  return folder
}
