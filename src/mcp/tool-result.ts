export function clipped(text: string | null, limit: number, retrieve: string): string | null {
  if (text === null || text.length <= limit) return text
  return `${text.slice(0, limit)}\n[${text.length - limit} characters omitted; ${retrieve}]`
}
