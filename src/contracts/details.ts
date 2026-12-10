export function splitDetails(output: string) {
  const lines = output.trimEnd().split(/\r?\n/)
  const start = lines.lastIndexOf('[[details]]')
  if (start < 0 || lines.at(-1) !== '[[/details]]') return { main: output, details: null }
  return {
    main: lines.slice(0, start).join('\n').trimEnd(),
    details: lines
      .slice(start + 1, -1)
      .join('\n')
      .trim(),
  }
}
