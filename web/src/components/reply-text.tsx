import type { OrchestratorTurn } from '@contracts/api'
import { splitDetails } from '@contracts/details'
import { cleanProgress } from '@contracts/progress'
import { Markdown } from '@/components/markdown'

export function ReplyText({ turn, onError }: { turn: OrchestratorTurn; onError: (message: string) => void }) {
  const { main, details, before, after } = splitDetails(cleanProgress(turn.output ?? ''))
  return (
    <>
      {Boolean(turn.progress?.length) && (
        <details>
          <summary className="w-fit cursor-pointer rounded-md py-1 text-xs text-muted-foreground">Progress</summary>
          <Markdown text={cleanProgress(turn.progress?.join('\n\n') ?? '')} onError={onError} />
        </details>
      )}
      {(before ?? main) && <Markdown text={before ?? main} onError={onError} />}
      {details && (
        <details>
          <summary className="w-fit cursor-pointer rounded-md py-1 text-xs text-muted-foreground">Details</summary>
          <Markdown text={details} onError={onError} />
        </details>
      )}
      {after && <Markdown text={after} onError={onError} />}
    </>
  )
}
