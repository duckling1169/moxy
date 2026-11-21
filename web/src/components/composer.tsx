import { ArrowUp, Plus } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import type { ModelChoice } from '@contracts/api'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_MB, MAX_ATTACHMENTS } from '@contracts/attachments'
import { DraftAttachment } from '@/components/attachments'
import { ComposerControls } from '@/components/composer-controls'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { reportingTo } from '@/lib/errors'
import { composerGutter, readingColumn } from '@/lib/styles'
import { cn } from '@/lib/utils'

function actionLabel(stopping: boolean, running: boolean): string {
  if (stopping) return 'Stop Moxy'
  return running ? 'Queue message' : 'Send'
}

export function Composer({
  orchestrator: actualOrchestrator,
  running,
  offline,
  onError,
  preview,
  placeholder = "What's up?",
}: {
  orchestrator: ModelChoice
  running: boolean
  offline: boolean
  onError: (message: string) => void
  preview?: { onSend: (text: string, files: File[]) => void }
  placeholder?: string
}) {
  const messageId = useId()
  const [previewOrchestrator, setPreviewOrchestrator] = useState(actualOrchestrator)
  const orchestrator = preview ? previewOrchestrator : actualOrchestrator
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ id: number; file: File }[]>([])
  const [sending, setSending] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const nextFileId = useRef(0)
  const uploaded = useRef(new WeakMap<File, string>())
  const lastSubmission = useRef<{ text: string; files: typeof files; id: string }>(null)
  const empty = text.trim() === '' && files.length === 0
  const stopping = running && empty
  const act = reportingTo(onError)

  const configure = (choice: ModelChoice) => {
    if (preview) setPreviewOrchestrator(choice)
    else void act(() => api.configure(choice))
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
    setFiles(current => [...current, ...selectedFiles.map(file => ({ file, id: nextFileId.current++ }))])
  }

  const submit = async () => {
    if (stopping) return void act(() => api.stop())
    if (empty || offline || sending) return
    if (preview) {
      preview.onSend(
        text.trim(),
        files.map(item => item.file),
      )
      setText('')
      setFiles([])
      return
    }
    setSending(true)
    await act(async () => {
      const message = text.trim()
      const previous = lastSubmission.current
      const id = previous?.text === message && previous.files === files ? previous.id : crypto.randomUUID()
      lastSubmission.current = { text: message, files, id }
      const attachments: string[] = []
      for (const { file } of files) {
        const uploadId = uploaded.current.get(file) ?? (await api.upload(file)).id
        uploaded.current.set(file, uploadId)
        attachments.push(uploadId)
      }
      await api.send(message, id, attachments)
      setText('')
      setFiles([])
      lastSubmission.current = null
    })
    setSending(false)
  }

  const label = actionLabel(stopping, running)
  return (
    <div className={cn(composerGutter, 'pt-1.5 pb-4 max-md:pb-2.5')}>
      <div className={readingColumn}>
        <div
          className="cursor-text rounded-xl border bg-popover p-1"
          data-testid="message-box"
          onClick={event => {
            if (!(event.target as Element).closest('button')) textarea.current?.focus()
          }}
          onDragOver={event => {
            if (event.dataTransfer.types.includes('Files')) event.preventDefault()
          }}
          onDrop={event => {
            if (!event.dataTransfer.files.length) return
            event.preventDefault()
            addFiles(event.dataTransfer.files)
          }}
        >
          {files.length > 0 && (
            <div className="flex flex-wrap gap-1.5 p-1.5 text-xs">
              {files.map(({ file, id }) => (
                <DraftAttachment
                  key={id}
                  file={file}
                  disabled={offline || sending}
                  onRemove={() => setFiles(current => current.filter(item => item.id !== id))}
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
          <div className="flex items-end gap-1">
            <Button
              variant="ghost"
              size="iconLg"
              className="text-muted-foreground [&_svg]:size-5"
              aria-label="Attach files"
              title="Attach files"
              disabled={offline || sending}
              onClick={() => picker.current?.click()}
            >
              <Plus />
            </Button>
            <label className="sr-only" htmlFor={messageId}>
              {preview ? 'Message Learn' : 'Message Moxy'}
            </label>
            <textarea
              ref={textarea}
              id={messageId}
              rows={1}
              className="block max-h-50 min-h-10 w-full min-w-0 resize-none bg-transparent py-2 text-foreground outline-none field-sizing-content placeholder:text-muted-foreground max-md:text-base"
              value={text}
              placeholder={placeholder}
              disabled={offline}
              readOnly={sending}
              onChange={event => setText(event.target.value)}
              onPaste={event => {
                if (!event.clipboardData.files.length) return
                if (!event.clipboardData.getData('text/plain')) event.preventDefault()
                addFiles(event.clipboardData.files)
              }}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                event.preventDefault()
                if (!empty) void submit()
              }}
            />
            <Button
              variant="ghost"
              size="iconLg"
              className="rounded-full hover:bg-transparent hover:opacity-85"
              aria-label={label}
              title={label}
              disabled={offline || sending || (empty && !running)}
              onClick={() => void submit()}
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground [&_svg]:size-4">
                {stopping ? <StopIcon /> : <ArrowUp />}
              </span>
            </Button>
          </div>
        </div>
        <ComposerControls orchestrator={orchestrator} offline={offline} preview={Boolean(preview)} onConfigure={configure} />
      </div>
    </div>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="4" y="4" width="8" height="8" rx="2" fill="currentColor" />
    </svg>
  )
}
