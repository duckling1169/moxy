import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import type { Message, ModelChoice, Snapshot } from '@contracts/api'
import type { Mention } from '@contracts/mentions'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_MB, MAX_ATTACHMENTS } from '@contracts/attachments'
import { DraftAttachment } from '@/components/attachments'
import { ComposerControls } from '@/components/composer-controls'
import { MentionChip } from '@/components/composer-menu'
import { Button } from '@/components/ui/button'
import { ComposerBox } from '@/components/ui/composer-box'
import { EmptyState } from '@/components/ui/empty-state'
import { api } from '@/lib/api'
import { useComposerDraft } from '@/hooks/use-composer-draft'
import { useComposerMenu } from '@/hooks/use-composer-menu'
import { useDraftFiles } from '@/hooks/use-draft-files'
import type { ChatTransport } from '@/lib/api'
import { addMention, serializeMentions } from '@/lib/composer-menu'
import { errorMessage, reportingTo } from '@/lib/errors'
import { composerGutter, readingColumn } from '@/lib/styles'
import { cn } from '@/lib/utils'

const FALLBACK_HINTS = [
  "What's next?",
  'Anything to build?',
  'Check on something?',
  'What needs doing?',
  'Any bugs to chase?',
  'Review something?',
  'Start a task?',
  'What are we on?',
]

export function MoxyComposer({ snapshot, offline, onError }: { snapshot: Snapshot; offline: boolean; onError: (message: string) => void }) {
  const [value, onChange] = useComposerDraft('orchestrator')
  const running = snapshot.conversation.some(entry => entry.role === 'orchestrator' && entry.turn.status === 'in_progress')
  return (
    <Composer
      value={value}
      onChange={onChange}
      orchestrator={snapshot.orchestrator}
      running={running}
      offline={offline}
      onError={onError}
      conversation={snapshot.conversation}
      menus
    />
  )
}

export function Composer({
  orchestrator,
  running,
  offline,
  onError,
  transport = api,
  label = 'Message Moxy',
  placeholder,
  conversation,
  value,
  scope = 'orchestrator',
  menus = false,
  onChange,
}: {
  orchestrator: ModelChoice
  running: boolean
  offline: boolean
  onError: (message: string) => void
  transport?: ChatTransport
  label?: string
  placeholder?: string
  conversation?: Message[]
  value: string
  scope?: string
  menus?: boolean
  onChange: (value: string) => void
}) {
  const [sendError, setSendError] = useState<string | null>(null)
  const text = value
  const setText = (next: string) => {
    setSendError(null)
    onChange(next)
  }
  const [files, setFiles] = useDraftFiles(scope)
  const [sending, setSending] = useState(false)
  const [mentions, setMentions] = useState<Mention[]>([])
  const input = useRef<HTMLTextAreaElement>(null)
  const menu = useComposerMenu({
    enabled: menus && !offline,
    text,
    onText: setText,
    onMention: mention => setMentions(current => addMention(current, mention)),
    inputRef: input,
  })
  const picker = useRef<HTMLInputElement>(null)
  const nextFileId = useRef((files.at(-1)?.id ?? -1) + 1)
  const uploaded = useRef(new WeakMap<File, string>())
  const lastSubmission = useRef<{ text: string; files: typeof files; mentions: Mention[]; id: string }>(null)
  const empty = text.trim() === '' && files.length === 0 && mentions.length === 0
  const act = reportingTo(onError)
  const latest = conversation?.findLast(entry => entry.role === 'orchestrator')?.turn
  const suggestion = latest?.suggestion
  const hint = (suggestion || FALLBACK_HINTS[(latest?.id ?? 0) % FALLBACK_HINTS.length]) ?? ''

  const configure = (choice: ModelChoice) => {
    void act(() => transport.configure(choice))
  }

  const addFiles = (selected: FileList) => {
    if (offline || sending) return
    if (files.length + selected.length > MAX_ATTACHMENTS) {
      onError(`Attach up to ${MAX_ATTACHMENTS} files per message`)
      return
    }
    const selectedFiles = Array.from(selected)
    const oversized = selectedFiles.find(file => file.size > MAX_ATTACHMENT_BYTES)
    if (oversized) {
      onError(`${oversized.name} is too large. Each file must be ${MAX_ATTACHMENT_MB} MB or smaller.`)
      return
    }
    setSendError(null)
    setFiles(current => [...current, ...selectedFiles.map(file => ({ file, id: nextFileId.current++ }))])
  }

  const submit = async () => {
    if (empty || offline || sending) return
    setSending(true)
    setSendError(null)
    try {
      const message = text.trim()
      const previous = lastSubmission.current
      const same = previous?.text === message && previous.files === files && previous.mentions === mentions
      const id = same ? previous.id : crypto.randomUUID()
      lastSubmission.current = { text: message, files, mentions, id }
      const attachments: string[] = []
      for (const { file } of files) {
        const uploadId = uploaded.current.get(file) ?? (await api.upload(file)).id
        uploaded.current.set(file, uploadId)
        attachments.push(uploadId)
      }
      await transport.send({ text: message, id, attachments, mentions: serializeMentions(mentions) })
      setText('')
      setFiles([])
      setMentions([])
      lastSubmission.current = null
    } catch (failure) {
      setSendError(errorMessage(failure))
    } finally {
      setSending(false)
    }
  }

  const attachments = (
    <>
      {mentions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-1.5 text-xs">
          {mentions.map(mention => (
            <MentionChip
              key={`${mention.kind}:${mention.id}`}
              mention={mention}
              disabled={sending}
              onRemove={() => {
                setSendError(null)
                setMentions(current => current.filter(item => item !== mention))
              }}
            />
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-1.5 text-xs">
          {files.map(({ file, id }) => (
            <DraftAttachment
              key={id}
              file={file}
              disabled={offline || sending}
              onRemove={() => {
                setSendError(null)
                setFiles(current => current.filter(item => item.id !== id))
              }}
            />
          ))}
        </div>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        onChange={event => {
          if (event.target.files) addFiles(event.target.files)
          event.target.value = ''
        }}
      />
    </>
  )

  return (
    <div className={cn(composerGutter, 'pt-1.5 pb-4 max-md:pb-2.5')}>
      {sendError && (
        <div role="alert" className={cn(readingColumn, 'pb-2')}>
          <EmptyState
            title="Couldn't send your message"
            description={sendError}
            action={
              <Button variant="link" size="inline" disabled={offline || empty || sending} onClick={() => void submit()}>
                Retry send
              </Button>
            }
          />
        </div>
      )}
      <ComposerBox
        className={readingColumn}
        testId="message-box"
        value={text}
        onChange={setText}
        onSend={() => void submit()}
        onStop={() => void act(() => transport.stop())}
        canSend={!empty}
        running={running}
        sending={sending}
        disabled={offline}
        label={label}
        placeholder={running ? 'Queue a follow-up…' : (placeholder ?? hint)}
        suggestion={running || placeholder ? undefined : (suggestion ?? undefined)}
        sendLabel={running ? 'Queue message' : 'Send'}
        stopLabel="Stop Moxy"
        attachments={attachments}
        menu={menus ? menu : undefined}
        inputRef={input}
        leading={
          <Button
            variant="ghost"
            size="iconLg"
            className="rounded-full border border-transparent text-muted-foreground [&_svg]:size-5"
            aria-label="Attach files"
            title="Attach files"
            disabled={offline || sending}
            onClick={() => picker.current?.click()}
          >
            <Plus />
          </Button>
        }
        footer={<ComposerControls orchestrator={orchestrator} offline={offline} onConfigure={configure} />}
        onDragOver={event => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={event => {
          if (!event.dataTransfer.files.length) return
          event.preventDefault()
          addFiles(event.dataTransfer.files)
        }}
        onPaste={event => {
          if (!event.clipboardData.files.length) return
          if (!event.clipboardData.getData('text/plain')) event.preventDefault()
          addFiles(event.clipboardData.files)
        }}
      />
    </div>
  )
}
