export function PreviewBanner({ error }: { error: string | null }) {
  const revision = import.meta.env.VITE_PREVIEW_REVISION
  return (
    <div className="flex-none border-b bg-card px-3 py-1 text-xs text-muted-foreground">
      <details aria-label="Preview build">
        <summary className="cursor-pointer">
          Preview · {revision.slice(0, 12)}
          {revision.endsWith('-dirty') ? ' (uncommitted)' : ''}
        </summary>
        <p className="break-words">
          {import.meta.env.VITE_PREVIEW_SOURCE} · {import.meta.env.VITE_PREVIEW_BUILT_AT}. Local samples; resets on refresh.
        </p>
      </details>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
