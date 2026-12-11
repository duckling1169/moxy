import type { ClosedTaskStatus } from '@contracts/api'

export type ClosedPaging = { loaded: boolean; cursor: string | null; loading: boolean }

export const freshClosed = (): Record<ClosedTaskStatus, ClosedPaging> => ({
  completed: { loaded: false, cursor: null, loading: false },
  dropped: { loaded: false, cursor: null, loading: false },
})

export const closedView = (paging: ClosedPaging, count: number, load: () => void) => ({
  loaded: paging.loaded,
  hasMore: paging.loaded ? paging.cursor !== null : count > 0,
  loading: paging.loading,
  load,
})
