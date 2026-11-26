import { createContext, useContext } from 'react'

import type { EngineModels } from '@contracts/api'
import type { Engine } from '@contracts/engines'
import { useFetched } from '@/hooks/use-fetched'
import { api } from '@/lib/api'

export const ModelCatalogOffline = createContext(false)

const MAX_AGE_MS = 30 * 60_000
const catalogs = new Map<Engine, { expires: number; request: Promise<EngineModels> }>()

function loadCatalog(engine: Engine, offline: boolean): Promise<EngineModels | null> {
  const cached = catalogs.get(engine)
  if (cached && (offline || cached.expires > Date.now())) return cached.request
  if (offline) return Promise.resolve(null)
  const request = api.models(engine)
  const entry = { expires: Date.now() + MAX_AGE_MS, request }
  catalogs.set(engine, entry)
  void request.then(
    result => {
      if (result.error) entry.expires = 0
    },
    () => {
      entry.expires = 0
    },
  )
  return request
}

export function useModelCatalog(engine: Engine) {
  const offline = useContext(ModelCatalogOffline)
  const catalog = useFetched(
    async signal => {
      const data = await loadCatalog(engine, offline)
      signal.throwIfAborted()
      return data
    },
    [engine, offline],
  )
  const data = catalog.data?.engine === engine ? catalog.data : null
  return {
    data,
    error: catalog.error,
    reload: () => {
      catalogs.delete(engine)
      catalog.reload()
    },
  }
}
