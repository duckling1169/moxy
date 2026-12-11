export type RecallPage<T> = { items: T[]; nextOffset: number | null; omittedCount: number }

export type NoteLinks = { taskIds: string[]; projectIds: number[]; repos: string[] }

export type NoteMeta = NoteLinks & {
  id: number
  title: string
  revision: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  source: { kind: string; ref: string } | null
  bodyLength: number
}

export type NoteSummary = NoteMeta & { excerpt: string; excerptCharacters: number }
export type NoteReference = Pick<NoteMeta, 'id' | 'title' | 'revision'>
export type NoteRead = NoteMeta & { body: string; returnedCharacters: number; nextOffset: number | null }

export type Project = {
  id: number
  name: string
  purpose: string
  createdAt: string
  updatedAt: string
  retiredAt: string | null
  taskIds: string[]
  repos: string[]
}
