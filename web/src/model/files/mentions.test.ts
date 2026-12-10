import { describe, expect, it } from 'vitest'
import cases from './mention-cases.json' with { type: 'json' }
import { linked, type Mention, mentions } from './mentions'
import type { FilesRoot } from './worktrees'

const project: FilesRoot = {
  key: 'app-1',
  path: '/Users/me/work/app',
  display: '~/work/app',
  branch: 'main',
  own: true,
}
const worktree = (path: string, branch: string): FilesRoot => ({
  key: `app-1@${branch}`,
  path,
  display: path.replace('/Users/me', '~'),
  branch,
  own: false,
})

/** A mention as the cases write it: [rel], [rel/] for a directory, [rel:from-to] with its lines. */
const written = (m: Mention) => `[${m.rel}${m.dir ? '/' : ''}${m.line ? `:${m.line.from}-${m.line.to}` : ''}]`

describe('mentions', () => {
  it.each(cases.words)('finds in $text: $found', ({ text, cwd, found }) => {
    const pieces = mentions(text, [project], cwd ?? project.path)
    expect(pieces.map(p => (typeof p === 'string' ? p : written(p))).join('')).toBe(found)
  })

  it('keeps the text whole, and the line apart from the path', () => {
    expect(mentions('at src/a.ts:12:3.', [project], project.path)).toEqual([
      'at ',
      { text: 'src/a.ts:12:3', root: 'app-1', rel: 'src/a.ts', dir: false, line: { from: 12, to: 12 } },
      '.',
    ])
    expect(mentions('src/a.ts', [project], project.path)).toEqual([
      { text: 'src/a.ts', root: 'app-1', rel: 'src/a.ts', dir: false },
    ])
  })

  it('leads into the other worktrees too, the deepest where they nest', () => {
    const roots = [
      project,
      worktree('/Users/me/work/app.wt/feat', 'feat'),
      worktree(`${project.path}/.wt/fix`, 'fix'),
    ]
    const at = (text: string) =>
      mentions(text, roots, project.path).flatMap(p => (typeof p === 'string' ? [] : [`${p.root}:${p.rel}`]))
    expect(at('/Users/me/work/app.wt/feat/a.ts ~/work/app/.wt/fix/b.md /Users/me/work/app/c.ts')).toEqual([
      'app-1@feat:a.ts',
      'app-1@fix:b.md',
      'app-1:c.ts',
    ])
  })
})

describe('linked', () => {
  it.each(cases.links)('leads $href to $to', ({ href, cwd, to }) => {
    const at = linked(href, [project], cwd ?? project.path)
    expect(at ? written(at) : null).toBe(to)
  })
})

describe('on Windows', () => {
  const win: FilesRoot = {
    key: 'win-1',
    path: 'C:/Users/me/work/app',
    display: '~/work/app',
    branch: 'main',
    own: true,
  }
  const found = (text: string) =>
    mentions(text, [win], win.path)
      .map(p => (typeof p === 'string' ? p : written(p)))
      .join('')

  it('reads a drive as the start of a path, not a label', () => {
    expect(found('see C:/Users/me/work/app/src/a.ts')).toBe('see [src/a.ts]')
    expect(found('in:C:/Users/me/work/app/src/a.ts')).toBe('in:[src/a.ts]')
  })

  it("takes a path written with '\\'", () => {
    expect(found('edited C:\\Users\\me\\work\\app\\src\\a.ts:12')).toBe('edited [src/a.ts:12-12]')
    expect(found('in c:\\Users\\me\\work\\app\\src\\a.ts')).toBe('in [src/a.ts]')
    expect(found('see src\\a.ts')).toBe('see [src/a.ts]')
  })

  it('follows a file: URL to a drive', () => {
    expect(linked('file:///C:/Users/me/work/app/docs/a.md', [win], win.path)?.rel).toBe('docs/a.md')
    expect(linked('C:/Users/me/work/app/docs', [win], win.path)?.rel).toBe('docs')
    expect(linked('\\\\?\\C:\\Users\\me\\work\\app\\a.md', [win], win.path)?.rel).toBe('a.md')
  })
})

describe('elsewhere', () => {
  it('reads a one-letter label before a path as a label, not a drive', () => {
    const found = mentions('a:/Users/me/work/app/src/a.ts', [project], project.path)
    expect(found.map(p => (typeof p === 'string' ? p : written(p))).join('')).toBe('a:[src/a.ts]')
  })

  it("leaves a '\\' in a path as part of a name", () => {
    expect(mentions('src\\a.ts', [project], project.path)).toEqual(['src\\a.ts'])
  })
})
