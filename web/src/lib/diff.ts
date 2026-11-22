type PatchLine = { text: string; kind: 'add' | 'del' | 'hunk' | 'context' }
export type PatchFile = { path: string; lines: PatchLine[] }

const IGNORED_META = /^(index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename (from|to) )/

function lineKind(line: string): PatchLine['kind'] {
  if (line.startsWith('diff --git') || line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return 'context'
}

function extractPath(header: string): string {
  const match = /^diff --git (?:"a\/.+"|a\/.+) (?:"b\/(.+)"|b\/(.+))$/.exec(header)
  return match?.[1] ?? match?.[2] ?? header.replace(/^diff --git a\/.+ b\//, '')
}

export function patchFiles(patch: string): PatchFile[] {
  const files: PatchFile[] = []
  let current: PatchFile | null = null
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = { path: extractPath(line), lines: [] }
      files.push(current)
      continue
    }
    if (IGNORED_META.test(line)) continue
    if (!current) {
      current = { path: '', lines: [] }
      files.push(current)
    }
    current.lines.push({ text: line, kind: lineKind(line) })
  }
  return files.filter(file => file.lines.length > 0 || file.path !== '')
}
