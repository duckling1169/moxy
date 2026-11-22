import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import type { ModelChoice } from '@contracts/api'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_MB, MAX_ATTACHMENTS } from '@contracts/attachments'
import { DraftAttachment } from '@/components/attachments'
import { ComposerControls } from '@/components/composer-controls'
import { Button } from '@/components/ui/button'
import { ComposerBox } from '@/components/ui/composer-box'
import { api } from '@/lib/api'
import { reportingTo } from '@/lib/errors'
import { composerGutter, readingColumn } from '@/lib/styles'
import { cn } from '@/lib/utils'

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
  const [previewOrchestrator, setPreviewOrchestrator] = useState(actualOrchestrator)
  const orchestrator = preview ? previewOrchestrator : actualOrchestrator
  const [text, setText] = useState('')
  const [files, setFiles] = useState<{ id: number; file: File }[]>([])
  const [sending, setSending] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const nextFileId = useRef(0)
  const uploaded = useRef(new WeakMap<File, string>())
  const lastSubmission = useRef<{ text: string; files: typeof files; id: string }>(null)
  const empty = text.trim() === '' && files.length === 0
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

  const attachments = (
    <>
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
    </>
  )

  return (
    <div className={cn(composerGutter, 'pt-1.5 pb-4 max-md:pb-2.5')}>
      <ComposerBox
        className={readingColumn}
        testId="message-box"
        value={text}
        onChange={setText}
        onSend={() => void submit()}
        onStop={() => void act(() => api.stop())}
        canSend={!empty}
        running={running}
        sending={sending}
        disabled={offline}
        label={preview ? 'Message Learn' : 'Message Moxy'}
        placeholder={running ? 'Queue a follow-up…' : placeholder}
        sendLabel={running ? 'Queue message' : 'Send'}
        stopLabel="Stop Moxy"
        attachments={attachments}
        leading={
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
        }
        footer={<ComposerControls orchestrator={orchestrator} offline={offline} preview={Boolean(preview)} onConfigure={configure} />}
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
