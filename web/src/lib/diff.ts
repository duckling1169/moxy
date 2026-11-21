export type PatchLine = { text: string; kind: 'add' | 'del' | 'hunk' | 'context' }

function lineKind(line: string): PatchLine['kind'] {
  if (line.startsWith('diff --git') || line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return 'context'
}

export function patchLines(patch: string): PatchLine[] {
  return patch
    .split('\n')
    .filter(line => !/^(index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename (from|to) )/.test(line))
    .map(line => ({
      text: line.startsWith('diff --git') ? line.replace(/^diff --git a\/.+ b\//, '@@ ') : line,
      kind: lineKind(line),
    }))
}
