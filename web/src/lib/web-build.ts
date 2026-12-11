const entry = 'script[type="module"][src]'

export function buildChanged(loaded: string | null, served: string | null): boolean {
  return Boolean(loaded && served && loaded !== served)
}

export async function reloadChangedBuild(signal: AbortSignal): Promise<void> {
  const loaded = document.querySelector(entry)?.getAttribute('src') ?? null
  const response = await fetch('/', { cache: 'no-store', signal })
  if (!response.ok) return
  const index = new DOMParser().parseFromString(await response.text(), 'text/html')
  if (!signal.aborted && buildChanged(loaded, index.querySelector(entry)?.getAttribute('src') ?? null)) {
    window.dispatchEvent(new Event('moxy-build-reload'))
    location.reload()
  }
}
