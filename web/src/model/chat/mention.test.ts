import { describe, expect, it } from 'vitest'
import {
  applyMention,
  buildMentionView,
  fileItems,
  type MentionItem,
  type MentionRole,
  type MentionScope,
  roleItems,
  rootFileItems,
  splitRefs,
  stepScope,
  typingMention,
} from './mention'
// The iPhone app checks its own against the same cases.
import cases from './mention-menu-cases.json'

/** An item as the cases write it: a directory ends in '/'. */
const written = (item: MentionItem) =>
  item.type === 'role' ? item.role.name : item.type === 'dir' ? `${item.path}/` : item.path

const read = (path: string): MentionItem =>
  path.endsWith('/') ? { type: 'dir', path: path.slice(0, -1) } : { type: 'file', path }

describe('typingMention', () => {
  it.each(cases.typing)('$text', ({ text, caret, found }) => {
    expect(typingMention(text, caret ?? text.length)).toEqual(found ?? undefined)
  })
})

describe('roleItems', () => {
  it.each(cases.roles)('$about', ({ roles, query, self, names }) => {
    expect(roleItems(roles as MentionRole[], query, self).map(written)).toEqual(names)
  })
})

describe('rootFileItems', () => {
  it.each(cases.root)('offers $items', ({ entries, limit, items }) => {
    const kinds = entries as { name: string; kind: 'dir' | 'file' | 'other' }[]
    expect(rootFileItems(kinds, limit).map(written)).toEqual(items)
  })
})

describe('fileItems', () => {
  it.each(cases.files)('$query', ({ query, limit, items }) => {
    expect(fileItems(cases.paths, query, limit).map(written)).toEqual(items)
  })

  it('offers at most eight by default and honors an explicit limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => `a/f${i}.ts`)
    expect(fileItems(many, 'f')).toHaveLength(8)
    expect(fileItems(many, 'f', 16)).toHaveLength(16)
  })
})

describe('stepScope and buildMentionView', () => {
  it('cycles all -> files -> roles -> all in both directions', () => {
    expect(stepScope('all', 1)).toBe('files')
    expect(stepScope('files', 1)).toBe('roles')
    expect(stepScope('roles', 1)).toBe('all')
    expect(stepScope('all', -1)).toBe('roles')
    expect(stepScope('roles', -1)).toBe('files')
  })

  it.each(cases.view)('$scope with "$query"', ({ scope, query, files, roles, shows, sections }) => {
    const view = buildMentionView({
      scope: scope as MentionScope,
      query,
      files: Array.from({ length: files }, (_, i) => ({ type: 'file', path: `file${i}.ts` })),
      roles: Array.from({ length: roles }, (_, i) => ({
        type: 'role',
        role: { name: `角色${i}`, live: true },
      })),
    })
    expect(view.effectiveScope).toBe(shows)
    expect(view.sections.map(({ items, ...s }) => ({ ...s, shown: items.length }))).toEqual(sections)
    expect(view.items).toEqual(view.sections.flatMap(s => s.items))
    expect(view.fileCount).toBe(files)
    expect(view.roleCount).toBe(query.includes('/') ? 0 : roles)
  })
})

describe('applyMention', () => {
  it.each(cases.apply)('$text gives $gives', ({ text, at, role, path, gives, caret }) => {
    const item: MentionItem = role ? { type: 'role', role: { name: role, live: false } } : read(path ?? '')
    expect(applyMention(text, at, item)).toEqual({ text: gives, caret })
  })
})

describe('splitRefs', () => {
  it.each(cases.refs)('$text', ({ text, pieces }) => {
    const cut = splitRefs(text)
    expect(cut.map(p => (typeof p === 'string' ? p : 'role' in p ? { role: p.role } : p))).toEqual(pieces)
    expect(cut.map(p => (typeof p === 'string' ? p : p.text)).join('')).toBe(text)
  })
  it('cuts out a message named', () => {
    const ref = '[isbell message: M12]'
    expect(splitRefs(`${ref} yes`)).toEqual([{ message: 'M12', text: ref }, ' yes'])
  })
})
