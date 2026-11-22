import type { Mermaid } from 'mermaid'

import { evenlySpaceXyChart } from './xychart-spacing'

export type MermaidResult = { ok: true; svg: string } | { ok: false; error: string }

const MAX_CACHE_ENTRIES = 200
const MAX_DIAGRAM_HEIGHT = 320
const MAX_FIT_WIDTH = 960
const cache = new Map<string, MermaidResult>()
const inFlight = new Map<string, Promise<MermaidResult>>()
let mermaidPromise: Promise<Mermaid> | null = null
let renderQueue: Promise<void> = Promise.resolve()
let renderCounter = 0

function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import('mermaid').then(module => module.default)
  return mermaidPromise
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map(channel => clampByte(channel).toString(16).padStart(2, '0')).join('')}`
}

export function cssColorToHex(value: string, fallback: string): string {
  const trimmed = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase()
  const shortHex = trimmed.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i)
  if (shortHex) return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`.toLowerCase()

  const rgb = trimmed.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (rgb) return toHex(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]))

  const srgb = trimmed.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i)
  if (srgb) return toHex(Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255)

  return fallback
}

function rawErrorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : ''
}

export function formatMermaidError(error: unknown): string {
  const raw = rawErrorText(error)
  const firstLine = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean)
  if (!firstLine) return 'Could not render diagram.'
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine
}

export function normalizeMermaidSvg(svg: string): string {
  return svg.replace(/<svg\b([^>]*)>/i, (match, attrs: string) => {
    const viewBox = attrs.match(/\bviewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i)
    if (!viewBox?.[3] || !viewBox[4]) return match
    const rawWidth = Number(viewBox[3])
    const rawHeight = Number(viewBox[4])
    if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight) || rawWidth <= 0 || rawHeight <= 0) return match

    const scale = rawHeight > MAX_DIAGRAM_HEIGHT ? MAX_DIAGRAM_HEIGHT / rawHeight : 1
    const width = Math.round(rawWidth * scale)
    const height = Math.round(rawHeight * scale)

    const styleMatch = attrs.match(/\bstyle=["']([^"']*)["']/i)
    const existingStyle = (styleMatch?.[1] ?? '').replace(/\bmax-width\s*:[^;]+;?/gi, '').trim()
    const maxWidthRule = width <= MAX_FIT_WIDTH ? 'max-width:100%' : 'max-width:none'
    const nextStyle = existingStyle ? `${existingStyle.replace(/;$/, '')};${maxWidthRule}` : maxWidthRule

    const cleaned = attrs
      .replace(/\s*\bwidth=["'][^"']*["']/gi, '')
      .replace(/\s*\bheight=["'][^"']*["']/gi, '')
      .replace(/\s*\bstyle=["'][^"']*["']/gi, '')

    return `<svg${cleaned} width="${width}" height="${height}" style="${nextStyle}">`
  })
}

export function getThemeKey(): string {
  const root = document.documentElement
  const mode = root.classList.contains('dark') ? 'dark' : 'light'
  const accent = root.style.getPropertyValue('--accent-choice').trim()
  return `${mode}:${accent}`
}

export function subscribeThemeKey(listener: () => void): () => void {
  const observer = new MutationObserver(listener)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  return () => observer.disconnect()
}

function resolveCssColors<K extends string>(entries: Record<K, readonly [string, string]>): Record<K, string> {
  const probe = document.createElement('span')
  probe.style.position = 'fixed'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  document.documentElement.appendChild(probe)
  const resolved = {} as Record<K, string>
  try {
    for (const [key, pair] of Object.entries(entries) as [K, readonly [string, string]][]) {
      const [expr, fallback] = pair
      probe.style.color = ''
      probe.style.color = expr
      resolved[key] = cssColorToHex(getComputedStyle(probe).color, fallback)
    }
  } finally {
    probe.remove()
  }
  return resolved
}

function buildThemeVariables() {
  const darkMode = document.documentElement.classList.contains('dark')
  const colors = resolveCssColors({
    background: ['var(--background)', darkMode ? '#0a0a0a' : '#ffffff'],
    card: ['var(--card)', darkMode ? '#111111' : '#fafafa'],
    popover: ['var(--popover)', darkMode ? '#181818' : '#ffffff'],
    foreground: ['var(--foreground)', darkMode ? '#ededed' : '#0a0a0a'],
    mutedForeground: ['var(--muted-foreground)', darkMode ? '#a3a3a3' : '#525252'],
    border: ['var(--border)', darkMode ? '#262626' : '#e5e5e5'],
    accent: ['var(--app-accent)', darkMode ? '#4ade80' : '#15803d'],
    accentSurface: ['var(--accent)', darkMode ? '#141f18' : '#f1f7f3'],
    green: ['var(--accent-green)', darkMode ? '#4ade80' : '#15803d'],
    blue: ['var(--accent-blue)', darkMode ? '#8bb2f4' : '#315fa8'],
    violet: ['var(--accent-violet)', darkMode ? '#bd9ae9' : '#7445a8'],
    teal: ['var(--accent-teal)', darkMode ? '#6cc6b8' : '#23776e'],
    amber: ['var(--accent-amber)', darkMode ? '#e8b968' : '#946215'],
    rose: ['var(--accent-rose)', darkMode ? '#e897b1' : '#a34061'],
  })

  const palette = [colors.accent, colors.blue, colors.violet, colors.teal, colors.amber, colors.rose, colors.green].filter(
    (color, index, list) => list.indexOf(color) === index,
  )
  const fontFamily = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'

  return {
    darkMode,
    fontFamily,
    fontSize: '14px',
    background: colors.card,
    primaryColor: colors.accentSurface,
    primaryTextColor: colors.foreground,
    primaryBorderColor: colors.accent,
    secondaryColor: colors.card,
    secondaryTextColor: colors.foreground,
    secondaryBorderColor: colors.border,
    tertiaryColor: colors.popover,
    tertiaryTextColor: colors.foreground,
    tertiaryBorderColor: colors.border,
    lineColor: colors.mutedForeground,
    textColor: colors.foreground,
    mainBkg: colors.card,
    nodeBorder: colors.accent,
    clusterBkg: colors.background,
    clusterBorder: colors.border,
    titleColor: colors.foreground,
    edgeLabelBackground: colors.card,
    actorBkg: colors.card,
    actorBorder: colors.accent,
    actorTextColor: colors.foreground,
    actorLineColor: colors.border,
    signalColor: colors.foreground,
    signalTextColor: colors.foreground,
    labelBoxBkgColor: colors.card,
    labelBoxBorderColor: colors.border,
    labelTextColor: colors.foreground,
    loopTextColor: colors.mutedForeground,
    noteBkgColor: colors.accentSurface,
    noteBorderColor: colors.border,
    noteTextColor: colors.foreground,
    pie1: palette[0],
    pie2: palette[1],
    pie3: palette[2],
    pie4: palette[3],
    pie5: palette[4],
    pie6: palette[5],
    pieTitleTextSize: '15px',
    pieSectionTextSize: '13px',
    pieLegendTextSize: '13px',
    pieTitleTextColor: colors.foreground,
    pieSectionTextColor: colors.background,
    pieLegendTextColor: colors.foreground,
    pieStrokeColor: colors.card,
    pieOuterStrokeColor: colors.border,
    xyChart: {
      backgroundColor: 'transparent',
      titleColor: colors.foreground,
      xAxisTitleColor: colors.mutedForeground,
      xAxisLabelColor: colors.mutedForeground,
      xAxisTickColor: colors.border,
      xAxisLineColor: colors.border,
      yAxisTitleColor: colors.mutedForeground,
      yAxisLabelColor: colors.mutedForeground,
      yAxisTickColor: colors.border,
      yAxisLineColor: colors.border,
      plotColorPalette: palette.join(','),
    },
  }
}

function cacheKey(source: string, themeKey: string): string {
  return `${themeKey}\0${source}`
}

function setCached(key: string, result: MermaidResult): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, result)
}

export function getCachedMermaid(source: string, themeKey: string): MermaidResult | undefined {
  return cache.get(cacheKey(source, themeKey))
}

export function renderMermaid(source: string, themeKey: string): Promise<MermaidResult> {
  const key = cacheKey(source, themeKey)
  const existing = cache.get(key)
  if (existing) return Promise.resolve(existing)
  const pending = inFlight.get(key)
  if (pending) return pending

  const job = new Promise<MermaidResult>(resolve => {
    renderQueue = renderQueue.then(async () => {
      const id = `moxy-mermaid-${++renderCounter}`
      try {
        const mermaid = await loadMermaid()
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: 'base',
          themeVariables: buildThemeVariables(),
          flowchart: { useMaxWidth: true, nodeSpacing: 32, rankSpacing: 36, padding: 10 },
          sequence: { useMaxWidth: true },
          pie: { useMaxWidth: true },
          xyChart: {
            useMaxWidth: true,
            width: 520,
            height: 260,
            titleFontSize: 15,
            titlePadding: 8,
            legendFontSize: 12,
            xAxis: { labelFontSize: 12, titleFontSize: 12 },
            yAxis: { labelFontSize: 12, titleFontSize: 12 },
          },
        })
        const spaced = evenlySpaceXyChart(source)
        await mermaid.parse(spaced)
        const { svg } = await mermaid.render(id, spaced)
        const result: MermaidResult = { ok: true, svg: normalizeMermaidSvg(svg) }
        setCached(key, result)
        resolve(result)
      } catch (error) {
        document.getElementById(id)?.remove()
        document.getElementById(`d${id}`)?.remove()
        const result: MermaidResult = { ok: false, error: formatMermaidError(error) }
        setCached(key, result)
        resolve(result)
      } finally {
        inFlight.delete(key)
      }
    })
  })

  inFlight.set(key, job)
  return job
}
