import { existsSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'

import type { Task, Worker } from '../contracts/api.js'
import { isEngine } from '../contracts/engines.js'
import type { ComposerMenu, Mention, MentionRef, MessageReferences } from '../contracts/mentions.js'
import { samePath } from '../repos/folders.js'
import type { Skill } from '../shared/skills.js'

const MENU_ENGINES = ['codex', 'claude', 'agy']
const LEADING_SKILL = /^\/([a-z0-9-]+)(?=\s|$)/

export type ReferenceSources = {
  skills: { list(): Skill[] }
  tasks: { listOpen(): Task[] }
  workers: { list(): Worker[] }
  sentRepos: () => string[]
}

function isGitFolder(path: string): boolean {
  return isAbsolute(path) && existsSync(join(path, '.git'))
}

function distinctPaths(paths: readonly string[]): string[] {
  const unique: string[] = []
  for (const path of paths) if (!unique.some(known => samePath(known, path))) unique.push(path)
  return unique
}

function repoMention(path: string): Mention {
  return { kind: 'repo', id: path, label: basename(path) || path }
}

export class MessageReferenceResolver {
  constructor(private readonly sources: ReferenceSources) {}

  menu(typedPath?: string): ComposerMenu {
    const { skills, tasks } = this.sources
    const repos = this.knownRepos()
    const typed = typedPath?.trim().replace(/[/\\]+$/, '')
    if (typed && isGitFolder(typed) && !repos.some(known => samePath(known, typed))) repos.push(typed)
    return {
      skills: skills.list().map(({ name, description }) => ({ name, description })),
      mentions: [
        ...tasks.listOpen().map((task): Mention => ({ kind: 'task', id: task.id, label: task.title })),
        ...repos.map(repoMention),
        ...MENU_ENGINES.map((engine): Mention => ({ kind: 'engine', id: engine, label: engine })),
      ],
    }
  }

  resolve(text: string, refs: readonly MentionRef[]): MessageReferences {
    const picked = refs.filter(ref => ref.kind === 'skill').map(ref => ref.id)
    const typed = LEADING_SKILL.exec(text.trimStart())?.[1]
    const skills = this.resolveSkills(typed ? [typed, ...picked] : picked)
    return { skills, mentions: this.resolveMentions(refs.filter(ref => ref.kind !== 'skill')) }
  }

  private knownRepos(): string[] {
    const { tasks, workers, sentRepos } = this.sources
    return distinctPaths([
      ...tasks.listOpen().flatMap(task => (task.repoRoot ? [task.repoRoot] : [])),
      ...workers.list().map(worker => worker.repo?.root ?? worker.folder),
      ...sentRepos(),
    ])
  }

  private resolveSkills(requested: string[]): MessageReferences['skills'] {
    const names = [...new Set(requested)]
    const available = this.sources.skills.list()
    return names.map(name => {
      const skill = available.find(item => item.name === name)
      if (!skill) throw new Error(`No skill called ${name}`)
      return { name, path: skill.path }
    })
  }

  private resolveMentions(refs: readonly MentionRef[]): Mention[] {
    const seen = new Set<string>()
    const resolved: Mention[] = []
    for (const ref of refs) {
      const key = `${ref.kind}:${ref.id}`
      if (seen.has(key)) continue
      seen.add(key)
      resolved.push(this.resolveMention(ref))
    }
    return resolved
  }

  private resolveMention({ kind, id }: MentionRef): Mention {
    if (kind === 'engine' && isEngine(id) && MENU_ENGINES.includes(id)) return { kind, id, label: id }
    if (kind === 'task') {
      const task = this.sources.tasks.listOpen().find(item => item.id === id)
      if (task) return { kind, id, label: task.title }
    }
    if (kind === 'repo') {
      const known = this.knownRepos().find(path => samePath(path, id))
      if (known) return repoMention(known)
      if (isGitFolder(id)) return repoMention(id)
    }
    throw new Error(`Cannot mention ${kind} ${id}`)
  }
}
