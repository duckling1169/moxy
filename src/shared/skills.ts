import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { z } from 'zod'

export const skillsRoot = fileURLToPath(new URL('../../skills/', import.meta.url))
const length = (max: number) => z.string().refine(value => Boolean(value.trim()) && Array.from(value).length <= max)
const metadata = z.object({
  name: length(64).refine(value => /^[a-z0-9-]+$/.test(value) && !value.startsWith('-') && !value.endsWith('-') && !value.includes('--')),
  description: length(1024),
  compatibility: length(500).optional(),
})

function skill(root: string, folder: string) {
  const path = resolve(root, folder, 'SKILL.md')
  const header = readFileSync(path, 'utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]
  const { name, description } = metadata.parse(parse(header ?? ''))
  if (name !== folder) throw new Error('name must match directory')
  const note = name === 'impeccable' ? `\n  Moxy usage note: ${resolve(root, folder, 'MOXY.md')}` : ''
  return { name, entry: `- ${name}: ${description} — ${path}${note}` }
}

export function discoverSkills(root: string) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter(dir => dir.isDirectory())
      .flatMap(dir => {
        try {
          return [skill(root, dir.name)]
        } catch (error) {
          console.warn(`Skipping skill ${dir.name}: ${String(error)}`)
          return []
        }
      })
  } catch (error) {
    console.warn(`Cannot read skills: ${String(error)}`)
    return []
  }
}

export function attachSkills(prompt: string, names?: string[]) {
  if (!names?.length) return prompt
  const available = discoverSkills(skillsRoot)
  const entries = [...new Set(names)].map(name => {
    const selected = available.find(item => item.name === name)
    if (!selected) throw new Error(`Unknown skill "${name}". Available skills: ${available.map(item => item.name).join(', ')}`)
    return selected.entry
  })
  return [prompt, '', 'Read and follow each attached skill and its usage note if listed.', ...entries].join('\n')
}
