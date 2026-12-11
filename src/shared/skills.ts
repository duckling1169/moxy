import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse, stringify } from 'yaml'
import { z } from 'zod'

export const skillsRoot = fileURLToPath(new URL('../../skills/', import.meta.url))
const length = (max: number) => z.string().refine(value => Boolean(value.trim()) && Array.from(value).length <= max)
const metadata = z.object({
  name: length(64).refine(value => /^[a-z0-9-]+$/.test(value) && !value.startsWith('-') && !value.endsWith('-') && !value.includes('--')),
  description: length(1024),
  compatibility: length(500).optional(),
})

type SkillSource = 'built-in' | 'user'
export type Skill = { name: string; description: string; path: string; source: SkillSource }

function skill(root: string, folder: string, source: SkillSource): Skill {
  const path = resolve(root, folder, 'SKILL.md')
  const header = readFileSync(path, 'utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]
  const { name, description } = metadata.parse(parse(header ?? ''))
  if (name !== folder) throw new Error('name must match directory')
  return { name, description, path, source }
}

function readSkills(root: string, source: SkillSource): Skill[] {
  let folders
  try {
    folders = readdirSync(root, { withFileTypes: true }).filter(dir => dir.isDirectory())
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`Cannot read skills: ${String(error)}`)
    return []
  }
  return folders.flatMap(dir => {
    try {
      return [skill(root, dir.name, source)]
    } catch (error) {
      console.warn(`Skipping skill ${dir.name}: ${String(error)}`)
      return []
    }
  })
}

export class SkillLibrary {
  constructor(
    private readonly builtInRoot: string,
    private readonly userRoot: string,
  ) {}

  list(): Skill[] {
    const merged = new Map<string, Skill>()
    for (const item of [...readSkills(this.builtInRoot, 'built-in'), ...readSkills(this.userRoot, 'user')]) merged.set(item.name, item)
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  save(input: { name: string; description: string; body: string }): Skill {
    const { name, description } = metadata.parse({ name: input.name, description: input.description.trim() })
    if (/[\r\n]/.test(description)) throw new Error('description must be one line')
    const folder = resolve(this.userRoot, name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(resolve(folder, 'SKILL.md'), `---\n${stringify({ name, description }, { lineWidth: 0 })}---\n\n${input.body.trim()}\n`)
    return skill(this.userRoot, name, 'user')
  }

  remove(name: string): { name: string; removed: true } {
    metadata.shape.name.parse(name)
    if (!readSkills(this.userRoot, 'user').some(item => item.name === name)) {
      const builtIn = readSkills(this.builtInRoot, 'built-in').some(item => item.name === name)
      throw new Error(builtIn ? `"${name}" is a built-in skill and cannot be deleted` : `No user skill named "${name}"`)
    }
    rmSync(resolve(this.userRoot, name), { recursive: true, force: true })
    return { name, removed: true }
  }

  attach(prompt: string, names?: string[]): string {
    if (!names?.length) return prompt
    const available = this.list()
    const entries = [...new Set(names)].map(name => {
      const selected = available.find(item => item.name === name)
      if (!selected) throw new Error(`Unknown skill "${name}". Available skills: ${available.map(item => item.name).join(', ')}`)
      return `- ${selected.name}: ${selected.description} — ${selected.path}`
    })
    return [prompt, '', 'Read and follow each attached skill.', ...entries].join('\n')
  }
}
