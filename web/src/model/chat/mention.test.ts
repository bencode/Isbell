import { describe, expect, it } from 'vitest'
import {
  applyMention,
  buildMentionView,
  fileItems,
  MAX_FILES_IN_ALL,
  MAX_ROLES_IN_ALL,
  MAX_SEARCH_FILES_IN_ALL,
  type MentionItem,
  type MentionRole,
  pathRef,
  roleItems,
  rootFileItems,
  splitRoleRefs,
  stepScope,
  typingMention,
} from './mention'

const end = (text: string) => typingMention(text, text.length)

describe('typingMention', () => {
  it('finds an @ at the start of a word, up to the caret', () => {
    expect(end('@')).toEqual({ start: 0, query: '' })
    expect(end('ask @张')).toEqual({ start: 4, query: '张' })
    expect(end('line\n@web/src/')).toEqual({ start: 5, query: 'web/src/' })
    expect(typingMention('see @comp and more', 9)).toEqual({ start: 4, query: 'comp' })
  })

  it('takes no @ inside a word, nor one a space has ended', () => {
    expect(end('me@example')).toBeUndefined()
    expect(end('@张 ')).toBeUndefined()
    expect(end('@@')).toBeUndefined()
    expect(end('plain')).toBeUndefined()
  })
})

const roles: MentionRole[] = [
  { name: '张衡', live: false, at: 1 },
  { name: '墨子', live: true },
  { name: '张骞', live: true },
  { name: 'Isbell', live: false },
  { name: '鲁班', live: true },
]
const names = (items: MentionItem[]) => items.map(i => (i.type === 'role' ? i.role.name : i.path))

describe('roleItems', () => {
  it('leaves out the agent itself and puts the running first', () => {
    expect(names(roleItems(roles, '', '墨子'))).toEqual(['张骞', '鲁班', '张衡', 'Isbell'])
  })

  it('ranks current-project roles ahead of other-project roles within running and away groups', () => {
    const mixed: MentionRole[] = [
      { name: '莫奈', live: true, here: false },
      { name: '达芬奇', live: false, here: true },
      { name: '塞尚', live: true, here: true },
      { name: '贝聿铭', live: true, here: false },
      { name: '米罗', live: true, here: true },
      { name: '维米尔', live: false, here: false },
    ]
    expect(names(roleItems(mixed, ''))).toEqual(['塞尚', '米罗', '莫奈', '贝聿铭', '达芬奇', '维米尔'])
  })

  it('keeps the names with the query in them, those starting with it first, ignoring case', () => {
    expect(names(roleItems(roles, '张', '墨子'))).toEqual(['张骞', '张衡'])
    expect(names(roleItems(roles, 'bell'))).toEqual(['Isbell'])
    expect(names(roleItems(roles, 'isB', 'isbell'))).toEqual([])
  })
})

describe('rootFileItems', () => {
  it('puts non-hidden entries before dotfiles, dirs before files, and skips other kinds', () => {
    const entries = [
      { name: '.git', kind: 'dir' as const },
      { name: '.cargo', kind: 'dir' as const },
      { name: 'web', kind: 'dir' as const },
      { name: 'crates', kind: 'dir' as const },
      { name: '.gitignore', kind: 'file' as const },
      { name: 'README.md', kind: 'file' as const },
      { name: 'Cargo.toml', kind: 'file' as const },
      { name: 'broken-link', kind: 'other' as const },
    ]
    expect(rootFileItems(entries)).toEqual([
      { type: 'dir', path: 'crates' },
      { type: 'dir', path: 'web' },
      { type: 'file', path: 'Cargo.toml' },
      { type: 'file', path: 'README.md' },
      { type: 'dir', path: '.cargo' },
      { type: 'dir', path: '.git' },
      { type: 'file', path: '.gitignore' },
    ])
    expect(rootFileItems(entries, 3)).toEqual([
      { type: 'dir', path: 'crates' },
      { type: 'dir', path: 'web' },
      { type: 'file', path: 'Cargo.toml' },
    ])
  })
})

const found = [
  'README.md',
  'docs/Release Notes.md',
  'web/src/app.tsx',
  'web/src/features/session/composer.tsx',
  'web/src/features/session/composer-status.tsx',
  'web/src/model/chat/slash.ts',
  'web/src/shell/mobile/composer.tsx',
]

describe('fileItems', () => {
  it('offers what is right inside a directory named with a trailing slash', () => {
    expect(fileItems(found, 'web/src/')).toEqual([
      { type: 'dir', path: 'web/src/features' },
      { type: 'dir', path: 'web/src/model' },
      { type: 'dir', path: 'web/src/shell' },
      { type: 'file', path: 'web/src/app.tsx' },
    ])
  })

  it('offers the directories named like the query with the files, the shallow first', () => {
    expect(names(fileItems(found, 'mob'))).toEqual([
      'web/src/shell/mobile',
      'web/src/shell/mobile/composer.tsx',
    ])
    expect(names(fileItems(found, 'comp'))).toEqual([
      'web/src/features/session/composer.tsx',
      'web/src/features/session/composer-status.tsx',
      'web/src/shell/mobile/composer.tsx',
    ])
    expect(names(fileItems(found, 'src/fe')).slice(0, 2)).toEqual([
      'web/src/features',
      'web/src/features/session',
    ])
  })

  it('offers at most eight by default and honors an explicit limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => `a/f${i}.ts`)
    expect(fileItems(many, 'f')).toHaveLength(8)
    expect(fileItems(many, 'f', 16)).toHaveLength(16)
  })
})

describe('stepScope and buildMentionView', () => {
  const manyRoles: MentionItem[] = Array.from({ length: 8 }, (_, i) => ({
    type: 'role',
    role: { name: `角色${i}`, live: true },
  }))
  const manyFiles: MentionItem[] = Array.from({ length: 10 }, (_, i) => ({
    type: 'file',
    path: `file${i}.ts`,
  }))

  it('cycles all -> files -> roles -> all in both directions', () => {
    expect(stepScope('all', 1)).toBe('files')
    expect(stepScope('files', 1)).toBe('roles')
    expect(stepScope('roles', 1)).toBe('all')
    expect(stepScope('all', -1)).toBe('roles')
    expect(stepScope('roles', -1)).toBe('files')
  })

  it('caps files (first) and roles (second) in all view and marks truncation', () => {
    const empty = buildMentionView({ scope: 'all', query: '', roles: manyRoles, files: manyFiles })
    expect(empty.effectiveScope).toBe('all')
    expect(empty.sections.map(s => s.kind)).toEqual(['files', 'roles'])
    expect(empty.sections[0]?.items).toHaveLength(MAX_FILES_IN_ALL)
    expect(empty.sections[0]?.truncated).toBe(true)
    expect(empty.sections[1]?.items).toHaveLength(MAX_ROLES_IN_ALL)
    expect(empty.sections[1]?.truncated).toBe(true)
    expect(empty.items).toHaveLength(MAX_FILES_IN_ALL + MAX_ROLES_IN_ALL)

    const searched = buildMentionView({ scope: 'all', query: 'f', roles: manyRoles, files: manyFiles })
    expect(searched.sections[0]?.items).toHaveLength(MAX_SEARCH_FILES_IN_ALL)
    expect(searched.sections[1]?.items).toHaveLength(MAX_ROLES_IN_ALL)
  })

  it('shows full lists in single-category scopes and narrows slash queries straight to files', () => {
    const rolesOnly = buildMentionView({ scope: 'roles', query: '', roles: manyRoles, files: manyFiles })
    expect(rolesOnly.sections).toHaveLength(1)
    expect(rolesOnly.sections[0]?.kind).toBe('roles')
    expect(rolesOnly.sections[0]?.items).toHaveLength(8)
    expect(rolesOnly.sections[0]?.truncated).toBe(false)

    const filesOnly = buildMentionView({ scope: 'files', query: '', roles: manyRoles, files: manyFiles })
    expect(filesOnly.sections).toHaveLength(1)
    expect(filesOnly.sections[0]?.kind).toBe('files')
    expect(filesOnly.sections[0]?.items).toHaveLength(10)

    const slashed = buildMentionView({ scope: 'roles', query: 'web/', roles: manyRoles, files: manyFiles })
    expect(slashed.effectiveScope).toBe('files')
    expect(slashed.roleCount).toBe(0)
    expect(slashed.sections.map(s => s.kind)).toEqual(['files'])
  })
})

describe('applyMention', () => {
  const role: MentionItem = { type: 'role', role: { name: '张衡', live: false } }

  it('puts a role in its own words, a space after it', () => {
    expect(applyMention('ask @张', { start: 4, query: '张' }, role)).toEqual({
      text: 'ask [isbell role: 张衡] ',
      caret: 22,
    })
  })

  it('keeps what follows the caret, without a second space', () => {
    const text = 'see @co and'
    expect(applyMention(text, { start: 4, query: 'co' }, { type: 'file', path: 'a/composer.tsx' })).toEqual({
      text: 'see a/composer.tsx and',
      caret: 19,
    })
  })

  it('quotes a path with spaces, and leaves a directory to go on into', () => {
    expect(
      applyMention('@rel', { start: 0, query: 'rel' }, { type: 'file', path: 'docs/Release Notes.md' }).text,
    ).toBe('"docs/Release Notes.md" ')
    expect(applyMention('@we', { start: 0, query: 'we' }, { type: 'dir', path: 'web/src' })).toEqual({
      text: '@web/src/',
      caret: 9,
    })
    expect(applyMention('@my', { start: 0, query: 'my' }, { type: 'dir', path: 'docs/My Dir' }).text).toBe(
      '"docs/My Dir/" ',
    )
    expect(pathRef('a/b.ts')).toBe('a/b.ts')
  })
})

describe('splitRoleRefs', () => {
  it('cuts out the roles named', () => {
    expect(splitRoleRefs('ask [isbell role: 张衡] about [isbell role: Isbell]!')).toEqual([
      'ask ',
      { role: '张衡', text: '[isbell role: 张衡]' },
      ' about ',
      { role: 'Isbell', text: '[isbell role: Isbell]' },
      '!',
    ])
    expect(splitRoleRefs('nothing here')).toEqual(['nothing here'])
  })
})
