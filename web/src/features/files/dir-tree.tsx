// Generic lazy directory tree rooted at an arbitrary path on a machine, reused for multi-file
// skill directories inside a SkillTabPane. Each subfolder lists only while open.

import { useEffect, useState } from 'react'
import { errorText, useI18n } from '../../core/i18n'
import { useListing } from '../../core/remote-files'
import { ancestors, join } from '../../model/files/paths'
import type { Listing } from '../../model/files/remote'
import { FileRow, FolderRow, indent } from './rows'

export type RootListing = { data?: Listing; error?: unknown }

type Props = {
  mid: string
  /** Absolute directory path to list. */
  root: string
  /** Currently active file relative to `root`. */
  current: string
  onSelect: (rel: string) => void
  /** Optional root-level filename to pin at the top (e.g. `SKILL.md`). */
  pinFirst?: string | undefined
  /** Pre-fetched root directory listing to avoid issuing a duplicate root `isbell.file.list`. */
  rootListing?: RootListing | undefined
}

export function DirTree({ mid, root, current, onSelect, pinFirst, rootListing }: Props) {
  const [open, setOpen] = useState<string[]>(() => (current ? ancestors(current) : []))

  useEffect(() => {
    if (!current) return
    const need = ancestors(current)
    if (!need.length) return
    setOpen(prev => {
      const missing = need.filter(dir => !prev.includes(dir))
      return missing.length ? [...prev, ...missing] : prev
    })
  }, [current])

  const toggle = (dir: string) =>
    setOpen(prev => (prev.includes(dir) ? prev.filter(d => d !== dir) : [...prev, dir]))

  if (rootListing !== undefined) {
    return (
      <ListingEntries
        mid={mid}
        root={root}
        rel=""
        depth={0}
        current={current}
        open={open}
        onToggle={toggle}
        onSelect={onSelect}
        pinFirst={pinFirst}
        listing={rootListing}
      />
    )
  }

  return (
    <FetchedLevel
      mid={mid}
      root={root}
      rel=""
      depth={0}
      current={current}
      open={open}
      onToggle={toggle}
      onSelect={onSelect}
      pinFirst={pinFirst}
    />
  )
}

type LevelProps = {
  mid: string
  root: string
  rel: string
  depth: number
  current: string
  open: readonly string[]
  onToggle: (dir: string) => void
  onSelect: (rel: string) => void
  pinFirst?: string | undefined
}

function FetchedLevel(props: LevelProps) {
  const listing = useListing(props.mid, join(props.root, props.rel))
  return <ListingEntries {...props} listing={listing} />
}

function ListingEntries({
  mid,
  root,
  rel,
  depth,
  current,
  open,
  onToggle,
  onSelect,
  pinFirst,
  listing: { data, error },
}: LevelProps & { listing: RootListing }) {
  const t = useI18n()
  const pad = indent(depth)
  if (error) {
    return (
      <p className="m-0 py-1 text-[12px] text-danger" style={pad}>
        {errorText(t, error)}
      </p>
    )
  }
  if (!data) {
    return (
      <p className="m-0 py-1 text-[12px] text-faint" style={pad}>
        {t('board.loading')}
      </p>
    )
  }
  if (!data.entries.length) {
    return (
      <p className="m-0 py-1 text-[12px] text-faint" style={pad}>
        {t('files.empty')}
      </p>
    )
  }

  const entries =
    rel === '' && pinFirst
      ? [
          ...data.entries.filter(e => e.kind !== 'dir' && e.name === pinFirst),
          ...data.entries.filter(e => !(e.kind !== 'dir' && e.name === pinFirst)),
        ]
      : data.entries
  const more = data.total - data.entries.length

  return (
    <>
      {entries.map(entry => {
        const child = rel ? `${rel}/${entry.name}` : entry.name
        if (entry.kind !== 'dir') {
          return (
            <FileRow
              key={entry.name}
              depth={depth}
              name={entry.name}
              onClick={() => onSelect(child)}
              on={child === current}
              label={entry.name}
              title={child}
            />
          )
        }
        const isOpen = open.includes(child)
        return (
          <div key={entry.name}>
            <FolderRow
              depth={depth}
              name={entry.name}
              open={isOpen}
              onToggle={() => onToggle(child)}
              label={entry.name}
              title={child}
            />
            {isOpen ? (
              <FetchedLevel
                mid={mid}
                root={root}
                rel={child}
                depth={depth + 1}
                current={current}
                open={open}
                onToggle={onToggle}
                onSelect={onSelect}
              />
            ) : null}
          </div>
        )
      })}
      {more > 0 ? (
        <p className="m-0 py-1 text-[11.5px] text-faint" style={pad}>
          {t('files.more', { n: more })}
        </p>
      ) : null}
    </>
  )
}
