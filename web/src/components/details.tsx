import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { PanelHeader } from '@/components/ui/panel-header'
import { Text } from '@/components/ui/text'
import type { Route } from '@/lib/route'
import { meta, stack } from '@/lib/styles'
import { cn } from '@/lib/utils'

export const DETAILS_SUBTITLE = cn(meta, 'gap-1.5')
export const DETAILS_BODY = 'flex flex-1 flex-col gap-4 overflow-auto px-4 py-3.5'

export type DetailsProps = {
  revision: number
  offline: boolean
  onNavigate: (route: Route) => void
  onBack: () => void
  onClose: () => void
  onError: (message: string) => void
}

export function DetailsHead({
  title,
  children,
  onBack,
  onClose,
}: { title: string; children?: ReactNode } & Pick<DetailsProps, 'onBack' | 'onClose'>) {
  return (
    <PanelHeader
      title={title}
      as="h2"
      titleClassName="max-md:my-1.5 max-md:line-clamp-2 max-md:py-0 max-md:text-pretty"
      onBack={onBack}
      backMobileOnly
      onClose={onClose}
      closeLabel="Close details"
      closeDesktopOnly
    >
      {children}
    </PanelHeader>
  )
}

export function DetailsPlaceholder({ error, onRetry, ...props }: DetailsProps & { error: string | null; onRetry?: () => void }) {
  return (
    <>
      <DetailsHead title="" {...props} />
      <div className={DETAILS_BODY}>
        {error ? (
          <div className={stack}>
            <Text as="div" tone="destructive" className="whitespace-pre-wrap" role="alert">
              {error}
            </Text>
            {onRetry && (
              <div>
                <Button variant="outline" size="sm" disabled={props.offline} onClick={onRetry}>
                  Retry
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Text as="div" tone="faint">
            Loading…
          </Text>
        )}
      </div>
    </>
  )
}
