// Claude events follow Claude Code's stream-json output: https://code.claude.com/docs/en/headless
// Codex events follow the Codex app-server protocol: https://github.com/openai/codex/tree/main/codex-rs/app-server

import { isAbsolute, relative } from 'node:path'

import type { ToolStep, WorkerStep } from '../../../contracts/api.js'
import type { ClawEvent } from './client.js'

const MAX_STEP_LENGTH = 140

type Json = Record<string, unknown>

export function latestStep(events: readonly ClawEvent[], cwd: string): WorkerStep | null {
  for (const event of [...events].reverse()) {
    const parsed = parse(event.content)
    const text = parsed && (claudeStep(parsed, cwd) ?? codexStep(parsed, cwd))
    if (text) return { text: clip(text), at: event.time }
  }
  return null
}

export function toolSteps(events: readonly ClawEvent[], cwd: string): ToolStep[] {
  const steps = new Map<string, ToolStep>()
  for (const block of events.flatMap(event => blocksOf(event))) pair(steps, block, cwd)
  return [...steps.values()]
}

function pair(steps: Map<string, ToolStep>, block: Json | null, cwd: string): void {
  if (block?.type === 'tool_use' && typeof block.id === 'string') {
    steps.set(block.id, { title: toolTitle(block, cwd) ?? `Using ${textOf(block.name)}`, status: 'pending' })
  }
  const step = block?.type === 'tool_result' && typeof block.tool_use_id === 'string' ? steps.get(block.tool_use_id) : undefined
  if (step) step.status = block?.is_error === true ? 'failed' : 'completed'
}

function claudeStep(event: Json, cwd: string): string | null {
  if (event.type === 'system' && event.subtype === 'task_started' && typeof event.description === 'string') return event.description
  if (event.type !== 'assistant') return null
  const content = (event.message as Json | undefined)?.content
  if (!Array.isArray(content)) return null
  const use = [...(content as (Json | null | undefined)[])].reverse().find(block => block?.type === 'tool_use')
  return use ? toolTitle(use, cwd) : null
}

function toolTitle(use: Json, cwd: string): string | null {
  const input = (use.input ?? {}) as Json
  const file = typeof input.file_path === 'string' ? shown(input.file_path, cwd) : null
  switch (use.name) {
    case 'Bash':
    case 'PowerShell':
      return typeof input.description === 'string' ? input.description : `Running ${textOf(input.command)}`
    case 'Edit':
    case 'MultiEdit':
      return file && `Editing ${file}`
    case 'Write':
      return file && `Writing ${file}`
    case 'Read':
      return file && `Reading ${file}`
    case 'Grep':
    case 'Glob':
      return `Searching for ${textOf(input.pattern)}`
    case 'Agent':
    case 'Task':
      return typeof input.description === 'string' ? input.description : 'Running a subagent'
    default:
      return `Using ${textOf(use.name)}`
  }
}

function codexStep(event: Json, cwd: string): string | null {
  if (event.method !== 'item/started') return null
  const item = (event.params as Json | undefined)?.item as Json | undefined
  switch (item?.type) {
    case 'commandExecution': {
      const command = Array.isArray(item.command) ? item.command.join(' ') : textOf(item.command)
      return `Running ${command}`
    }
    case 'fileChange': {
      const paths = Array.isArray(item.changes) ? item.changes.map((change: Json) => shown(textOf(change.path), cwd)) : []
      return paths.length ? `Editing ${paths.join(', ')}` : 'Editing files'
    }
    case 'mcpToolCall':
      return `Using ${textOf(item.tool, 'a tool')}`
    case 'webSearch':
      return `Searching the web for ${textOf(item.query)}`
    default:
      return null
  }
}

function textOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback
}

function parse(content: string): Json | null {
  try {
    const value = JSON.parse(content) as unknown
    return value && typeof value === 'object' ? (value as Json) : null
  } catch {
    return null
  }
}

function shown(path: string, cwd: string): string {
  if (!isAbsolute(path)) return path
  const inside = relative(cwd, path)
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside.replaceAll('\\', '/') : path
}

function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_STEP_LENGTH ? `${line.slice(0, MAX_STEP_LENGTH - 1)}…` : line
}

export function toolStepOpen(events: readonly ClawEvent[]): boolean {
  const open = new Set<string>()
  for (const event of events) {
    for (const block of blocksOf(event)) {
      if (block?.type === 'tool_use' && typeof block.id === 'string') open.add(block.id)
      if (block?.type === 'tool_result' && typeof block.tool_use_id === 'string') open.delete(block.tool_use_id)
    }
  }
  return open.size > 0
}

function blocksOf(event: ClawEvent): (Json | null)[] {
  const content = (parse(event.content)?.message as Json | undefined)?.content
  return Array.isArray(content) ? (content as (Json | null)[]) : []
}
