import { describe, expect, it } from 'vitest'
import { linked, mentions } from './mentions'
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
const found = (text: string, cwd = project.path, roots = [project]) =>
  mentions(text, roots, cwd).flatMap(p => (typeof p === 'string' ? [] : [p.rel + (p.dir ? '/' : '')]))

describe('mentions', () => {
  it('finds paths with a directory and an extension, as written around them', () => {
    expect(found('Changed `web/src/model/projects.ts`, see docs/setup.md.')).toEqual([
      'web/src/model/projects.ts',
      'docs/setup.md',
    ])
    expect(found('改好了：web/src/a.ts 里的')).toEqual(['web/src/a.ts'])
  })

  it('keeps the text whole and leaves the line out of the path', () => {
    const pieces = mentions('at src/a.ts:12:3.', [project], project.path)
    expect(pieces).toEqual([
      'at ',
      { text: 'src/a.ts:12:3', root: 'app-1', rel: 'src/a.ts', dir: false },
      '.',
    ])
  })

  it('reads relative paths from the agent directory, and none above the root or from outside it', () => {
    const cwd = `${project.path}/web`
    expect(found('./src/a.ts and ../README.md', cwd)).toEqual(['web/src/a.ts', 'README.md'])
    expect(found('../../other/x.ts', cwd)).toEqual([])
    expect(found('src/a.ts', '/Users/me/work/other')).toEqual([])
  })

  it('takes absolute paths inside the project only', () => {
    expect(found('/Users/me/work/app/src/a.ts and ~/work/app/b.md')).toEqual(['src/a.ts', 'b.md'])
    expect(found('/Users/me/work/other/a.ts and /etc/hosts')).toEqual([])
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

  it('takes a bare name only with a plain file extension', () => {
    expect(found('Ran calc.py and edited package.json')).toEqual(['calc.py', 'package.json'])
    expect(found('isbell.fmap.dev runs 0.2.0 on Node.js, e.g. now')).toEqual([])
  })

  it('leaves out addresses and words joined by a slash', () => {
    expect(found('see https://isbell.fmap.dev/a.html; read/write and/or')).toEqual([])
  })

  it('leaves out a label or Chinese written up against a path', () => {
    const pieces = mentions('路径:src/a.ts:12的第3行', [project], project.path)
    expect(pieces).toEqual([
      '路径:',
      { text: 'src/a.ts:12', root: 'app-1', rel: 'src/a.ts', dir: false },
      '的第3行',
    ])
    expect(found('修改了web/src/a.ts文件, see:docs/setup.md and 目录:web/src/')).toEqual([
      'web/src/a.ts',
      'docs/setup.md',
      'web/src/',
    ])
    expect(found('见~/work/app/b.md 和 /Users/me/work/app/c.ts里')).toEqual(['b.md', 'c.ts'])
    expect(found('见/Users/me/work/app/c.ts 和 src/a.ts#L12的')).toEqual(['c.ts', 'src/a.ts'])
  })

  it('keeps Chinese names of files and directories whole', () => {
    expect(found('docs/设计.md 和 设计/说明.md')).toEqual(['docs/设计.md', '设计/说明.md'])
    expect(found('see:https://isbell.fmap.dev/a.html')).toEqual([])
  })

  it('marks a path ending in a slash as a directory', () => {
    expect(found('look in web/src/')).toEqual(['web/src/'])
  })

  it('leaves out a line written as GitHub writes it', () => {
    expect(found('see src/a.ts#L12 and src/b.ts#L3-L9')).toEqual(['src/a.ts', 'src/b.ts'])
  })

  it('takes a file known by a name with no extension', () => {
    expect(found('deploy/Dockerfile, Makefile and ./LICENSE')).toEqual([
      'deploy/Dockerfile',
      'Makefile',
      'LICENSE',
    ])
  })
})

describe('linked', () => {
  const to = (href: string, cwd = project.path) => {
    const at = linked(href, [project], cwd)
    return at && `${at.rel}${at.dir ? '/' : ''}`
  }

  it('reads an address as a path, with or without an extension', () => {
    expect(to('src/a.ts')).toBe('src/a.ts')
    expect(to('src/a.ts#L42')).toBe('src/a.ts')
    expect(to('src/a.ts:42')).toBe('src/a.ts')
    expect(to('web/src')).toBe('web/src')
    expect(to('web/src/')).toBe('web/src/')
    expect(to('./b.md', `${project.path}/docs`)).toBe('docs/b.md')
  })

  it('reads absolute paths and file URLs on this machine, their escapes undone', () => {
    expect(to('/Users/me/work/app/docs/%E8%AE%BE%E8%AE%A1.md')).toBe('docs/设计.md')
    expect(to('~/work/app/my%20file.md')).toBe('my file.md')
    expect(to('file:///Users/me/work/app/src/a.ts#L3')).toBe('src/a.ts')
    expect(to('file://localhost/Users/me/work/app/src/a.ts')).toBe('src/a.ts')
  })

  it('leads nowhere outside the project, nor to other schemes or anchors', () => {
    expect(to('/tmp/x.png')).toBeUndefined()
    expect(to('file:///etc/hosts')).toBeUndefined()
    expect(to('mailto:a@b.c')).toBeUndefined()
    expect(to('#heading')).toBeUndefined()
    expect(to('../x.ts')).toBeUndefined()
  })
})
