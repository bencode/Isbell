import { describe, expect, it } from 'vitest'
import cases from './mention-cases.json' with { type: 'json' }
import { decide, type Inside, linked, type Mention, mentions, type Piece } from './mentions'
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
const inside = (m: Inside) => `[${m.rel}${m.dir ? '/' : ''}${m.line ? `:${m.line.from}-${m.line.to}` : ''}]`

/** One outside the project is written as it stood, for it counts only once its machine is asked; a
 * name alone, as where it is looked for first. */
const written = (p: Piece): string => {
  if (typeof p === 'string') return p
  if ('places' in p) return p.places[0] && 'rel' in p.places[0].to ? inside(p.places[0].to) : p.text
  return 'rel' in p ? inside(p) : p.text
}

describe('mentions', () => {
  it.each(cases.words)('finds in $text: $found', ({ text, cwd, found }) => {
    const pieces = mentions(text, [project], cwd ?? project.path)
    expect(pieces.map(written).join('')).toBe(found)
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
      mentions(text, roots, project.path).flatMap(p =>
        typeof p === 'object' && 'rel' in p ? [`${p.root}:${p.rel}`] : [],
      )
    expect(at('/Users/me/work/app.wt/feat/a.ts ~/work/app/.wt/fix/b.md /Users/me/work/app/c.ts')).toEqual([
      'app-1@feat:a.ts',
      'app-1@fix:b.md',
      'app-1:c.ts',
    ])
  })
})

/** Where each file the machine is asked for in `text` is looked for, in order, and what it leads to. */
const asked = (text: string, roots: FilesRoot[], cwd: string) =>
  mentions(text, roots, cwd).flatMap(p =>
    typeof p === 'object' && 'places' in p
      ? [p.places.map(({ dir, name, to }) => [dir, name, 'path' in to ? to.path : to.rel])]
      : [],
  )

describe('paths the machine is asked for', () => {
  it('are whole ones outside the project, whatever they are named', () => {
    const at = (text: string) => asked(text, [project], project.path)
    expect(at('路径:/tmp/a.md 和 ~/.rec/plan.md:3, /etc/hosts')).toEqual([
      [['/tmp', 'a.md', '/tmp/a.md']],
      [['~/.rec', 'plan.md', '~/.rec/plan.md']],
      [['/etc', 'hosts', '/etc/hosts']],
    ])
    expect(at('file:///tmp/my%20a.md, /clear')).toEqual([
      [['/tmp', 'my a.md', '/tmp/my a.md']],
      [['/', 'clear', '/clear']],
    ])
  })

  it('are never directories, nor on another host', () => {
    expect(asked('/tmp/ //host/a.md file://host/a.md', [project], project.path)).toEqual([])
    const windows = { ...project, path: 'C:/work/app', display: '~/work/app' }
    expect(
      asked('\\\\host\\share\\a.md /tmp/a.md D:\\x\\a.md C:\\work\\app\\b.md', [windows], windows.path),
    ).toEqual([[['D:/x', 'a.md', 'D:/x/a.md']]])
  })

  it("are names alone, in the agent's directory before the top of its root", () => {
    expect(asked('README.md', [project], `${project.path}/web`)).toEqual([
      [
        [`${project.path}/web`, 'README.md', 'web/README.md'],
        [project.path, 'README.md', 'README.md'],
      ],
    ])
    expect(asked('README.md', [project], '/elsewhere')).toEqual([])
  })

  it('lead to the first place that has the file, once those before it are known not to', () => {
    const to = (name: string): Mention => ({ text: name, path: `/${name}` })
    const p = {
      text: 'x',
      places: [
        { dir: '/a', name: 'x', to: to('a') },
        { dir: '/b', name: 'x', to: to('b') },
      ],
    }
    const known = (at: Record<string, boolean>) => decide(p, ({ dir }) => at[dir])
    expect(known({ '/a': true, '/b': true })).toEqual(to('a'))
    expect(known({ '/a': false, '/b': true })).toEqual(to('b'))
    expect(known({ '/b': true })).toBeUndefined()
    expect(known({ '/a': false, '/b': false })).toBe(false)
  })
})

describe('linked', () => {
  it('leads to a file outside the project too, by its whole path', () => {
    expect(linked('/tmp/a%20b.md#L3', [project], project.path)).toEqual({
      text: '/tmp/a%20b.md#L3',
      path: '/tmp/a b.md',
      line: { from: 3, to: 3 },
    })
    expect(linked('//host/a.md', [project], project.path)).toBeUndefined()
  })

  it.each(cases.links)('leads $href to $to', ({ href, cwd, to }) => {
    const at = linked(href, [project], cwd ?? project.path)
    expect(at && 'rel' in at ? inside(at) : null).toBe(to)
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
    expect(linked('file:///C:/Users/me/work/app/docs/a.md', [win], win.path)).toMatchObject({
      rel: 'docs/a.md',
    })
    expect(linked('C:/Users/me/work/app/docs', [win], win.path)).toMatchObject({ rel: 'docs' })
    expect(linked('\\\\?\\C:\\Users\\me\\work\\app\\a.md', [win], win.path)).toMatchObject({ rel: 'a.md' })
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
