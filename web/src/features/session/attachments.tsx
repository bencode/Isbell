// Files for an agent: each goes to its machine as soon as it is added, pasted, dropped or picked,
// and the agent is told where it landed there.

import { Paperclip, X } from 'lucide-react'
import { type ClipboardEvent, type DragEvent, useRef, useState } from 'react'
import { type Side, Tip } from '../../components/tip'
import { type Attachment, type Held, nextId } from '../../core/drafts'
import { errorText, useI18n } from '../../core/i18n'
import { useSpace, useSpaceView } from '../../core/space'
import { UPLOAD_MAX, upload } from '../../model/files/remote'
import { machineOf } from '../../model/space'
import { useObjectUrl } from '../../utils/object-url'

/** Files added for machine `mid`, named `machine`, listed in `held`. With `landed`, each is handed
 * over as soon as it is on the machine and leaves the list; without it, `paths` holds them until
 * they are sent. */
export function useAttachments(
  mid: string,
  machine: string,
  [items, setItems]: Held,
  landed?: (path: string) => void,
) {
  const t = useI18n()
  const space = useSpace()
  const methods = machineOf(useSpaceView().machines, mid)?.state.caps.methods
  const taken = !!methods?.includes('isbell.file.upload')
  const [problem, setProblem] = useState<string>()
  // Taken off the list while on its way: it still lands, but is not handed over.
  const removed = useRef(new Set<number>())
  const patch = (id: number, change: Partial<Attachment>) =>
    setItems(all => all.map(a => (a.id === id ? { ...a, ...change } : a)))

  const send = async (id: number, file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const path = await upload(space.openStream, mid, file.name, bytes, sent => patch(id, { sent }))
      if (!landed) return patch(id, { path })
      if (!removed.current.has(id)) landed(path)
      setItems(all => all.filter(a => a.id !== id))
    } catch (err) {
      patch(id, { error: errorText(t, err) })
    }
  }

  const add = (files: File[]) => {
    if (!files.length) return
    if (!taken) return setProblem(t('upload.unsupported', { machine }))
    setProblem(undefined)
    const added = files.map(file => {
      const tooLarge = file.size > UPLOAD_MAX ? { error: t('upload.tooLarge') } : {}
      // Handed over as it lands, one is not listed long enough to be told apart.
      const image = !landed && file.type.startsWith('image/') ? { image: file } : {}
      return {
        file,
        item: { id: nextId(), name: file.name, size: file.size, sent: 0, ...tooLarge, ...image },
      }
    })
    setItems(all => [...all, ...added.map(a => a.item)])
    for (const { file, item } of added) if (!item.error) void send(item.id, file)
  }

  return {
    /** Whether the machine's gateway takes files. */
    taken,
    items,
    add,
    /** For a paste: files in it are added, and nothing else hears of it; text is left alone. */
    paste: (e: ClipboardEvent) => {
      const pasted = [...e.clipboardData.files]
      if (!pasted.length) return
      e.preventDefault()
      e.stopPropagation()
      add(pasted)
    },
    drop: {
      onDragOver: (e: DragEvent) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      },
      onDrop: (e: DragEvent) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        add([...e.dataTransfer.files])
      },
    },
    /** Leaves the file on the machine, for its temporary directory to clear. */
    remove: (id: number) => {
      removed.current.add(id)
      setItems(all => all.filter(a => a.id !== id))
    },
    clearProblem: () => setProblem(undefined),
    paths: items.flatMap(a => (a.path ? [a.path] : [])),
    uploading: items.some(a => !a.path && !a.error),
    problem,
  }
}

export function PickFiles({
  onPick,
  className = 'inline-flex size-6 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-raised-2 hover:text-text',
  disabled = false,
  size = 15,
  strokeWidth,
  tip,
  tipSide = 'bottom',
}: {
  onPick: (files: File[]) => void
  className?: string
  disabled?: boolean
  size?: number
  strokeWidth?: number
  /** Shown in a Tip popup instead of a native title attribute when provided. */
  tip?: string
  tipSide?: Side
}) {
  const t = useI18n()
  const picker = useRef<HTMLInputElement>(null)
  const label = tip ?? t('upload.attach')
  const button = (
    <button
      type="button"
      disabled={disabled}
      onClick={() => picker.current?.click()}
      aria-label={label}
      title={tip ? undefined : label}
      className={className}
    >
      <Paperclip
        size={size}
        {...(strokeWidth === undefined ? {} : { strokeWidth, absoluteStrokeWidth: true })}
      />
    </button>
  )
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={e => {
          onPick([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {tip ? (
        <Tip label={tip} side={tipSide}>
          {button}
        </Tip>
      ) : (
        button
      )}
    </>
  )
}

export function Attachments({ items, onRemove }: { items: Attachment[]; onRemove: (id: number) => void }) {
  if (!items.length) return null
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
      {items.map(a => (
        <Item key={a.id} item={a} onRemove={() => onRemove(a.id)} />
      ))}
    </ul>
  )
}

/** An image as a thumbnail; any other file by its name, and an image too that this page no longer
 * holds, having been loaded again, or that the browser cannot show, as with a HEIC photo. */
function Item({ item: a, onRemove }: { item: Attachment; onRemove: () => void }) {
  const t = useI18n()
  const [broken, setBroken] = useState(false)
  const image = broken ? undefined : a.image
  const src = useObjectUrl(image)
  return (
    <li
      title={a.error ?? a.path ?? a.name}
      className={`relative flex max-w-64 items-center gap-1.5 border bg-bg text-[12px] ${image ? 'overflow-hidden rounded-lg' : 'rounded-md py-0.5 pr-0.5 pl-2'} ${a.error ? 'border-danger text-danger' : 'border-line text-text'}`}
    >
      {image ? (
        <img
          src={src}
          alt={a.name}
          onError={() => setBroken(true)}
          className="block h-14 w-auto min-w-14 max-w-28 flex-none object-cover"
        />
      ) : (
        <>
          <Paperclip size={12} className="flex-none opacity-60" />
          <span className="min-w-0 truncate">{a.name}</span>
        </>
      )}
      {a.error ? (
        <span className={`min-w-0 text-[11px] ${image ? 'line-clamp-3 pr-7' : 'truncate'}`}>{a.error}</span>
      ) : a.path ? null : (
        <span
          className={`flex-none font-mono text-[11px] ${image ? 'absolute inset-0 grid place-items-center bg-black/45 font-semibold text-white' : 'text-faint'}`}
        >
          {Math.floor((a.sent * 100) / Math.max(a.size, 1))}%
        </span>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('upload.remove')}
        title={t('upload.remove')}
        className={`inline-flex size-5 flex-none cursor-pointer items-center justify-center border-0 ${image ? 'absolute top-0.5 right-0.5 rounded-full bg-black/60 text-white' : 'rounded bg-transparent text-faint hover:text-text'}`}
      >
        <X size={12} />
      </button>
    </li>
  )
}
