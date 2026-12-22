import { expect, test } from 'vitest'
import {
  ancestors,
  fromFileUrl,
  isAbsPath,
  isUnder,
  join,
  outsidePath,
  outsideRest,
  relative,
  resolveLink,
  toWire,
  trimSlash,
  wirePaths,
} from './paths'

test('paths move between absolute and root-relative', () => {
  expect(join('/w/isbell/', 'docs/a.md')).toBe('/w/isbell/docs/a.md')
  expect(join('/w/isbell', '')).toBe('/w/isbell')
  expect(relative('/w/isbell', '/w/isbell/web/src')).toBe('web/src')
  expect(relative('/w/isbell', '/w/isbell')).toBe('')
  expect(relative('/w/isbell', '/w/isbell-two/x')).toBeUndefined()
  expect(ancestors('web/src/main.tsx')).toEqual(['web', 'web/src'])
  expect(ancestors('README.md')).toEqual([])
})

test('a whole path goes into an address and comes back', () => {
  for (const path of ['/tmp/a.md', '~/.rec/a.md', 'C:/work/a.md'])
    expect(outsidePath(outsideRest(path))).toBe(path)
})

test('a link opens a file under the root, jumps, leaves for the web, or goes nowhere', () => {
  const from = 'docs/guide/intro.md'
  expect(resolveLink(from, 'setup.md#run')).toEqual({ kind: 'file', rel: 'docs/guide/setup.md' })
  expect(resolveLink(from, '../../README.md?plain')).toEqual({ kind: 'file', rel: 'README.md' })
  expect(resolveLink(from, './my%20notes.md')).toEqual({ kind: 'file', rel: 'docs/guide/my notes.md' })
  expect(resolveLink(from, '#the-end')).toEqual({ kind: 'anchor', id: 'the-end' })
  expect(resolveLink(from, 'https://example.com')).toEqual({ kind: 'external' })
  expect(resolveLink(from, '../../../outside.md')).toEqual({ kind: 'inert' })
  expect(resolveLink(from, '/etc/hosts')).toEqual({ kind: 'inert' })
  expect(resolveLink(from, 'javascript:alert(1)')).toEqual({ kind: 'inert' })
})

test('a Windows path is absolute by its drive, and travels with / between segments', () => {
  expect(isAbsPath('C:/Users/me')).toBe(true)
  expect(isAbsPath('/Users/me')).toBe(true)
  expect(isAbsPath('src/a.ts')).toBe(false)
  expect(isAbsPath('C:')).toBe(false)
  expect(toWire('c:\\Users\\me\\proj\\')).toBe('C:/Users/me/proj/')
  expect(toWire('\\\\host\\share\\x')).toBe('//host/share/x')
  expect(toWire('/Users/me/a\\b')).toBe('/Users/me/a\\b')
  expect(fromFileUrl('file:///C:/Users/me/a.md')).toBe('C:/Users/me/a.md')
  expect(fromFileUrl('file:///Users/me/a.md')).toBe('/Users/me/a.md')
  expect(fromFileUrl('file://localhost/srv/a')).toBe('/srv/a')
  expect(toWire('\\\\?\\C:\\Users\\me')).toBe('C:/Users/me')
  expect(toWire('\\\\?\\UNC\\host\\share\\x')).toBe('//host/share/x')
})

test("a drive's root is a root: kept whole, and, as '/', holds nothing but itself", () => {
  expect(trimSlash('C:/')).toBe('C:/')
  expect(trimSlash('C:/x/')).toBe('C:/x')
  expect(trimSlash('/')).toBe('/')
  expect(trimSlash('')).toBe('')
  expect(isUnder('C:/x', 'C:/')).toBe(false)
  expect(isUnder('/x', '/')).toBe(false)
  expect(isUnder('C:/x/y', 'C:/x')).toBe(true)
  expect(isUnder('C:/xy', 'C:/x')).toBe(false)
  expect(relative('C:/', 'C:/x/y')).toBe('x/y')
  expect(relative('C:/w/app', 'C:/w/app/src/a.ts')).toBe('src/a.ts')
})

test("a Windows machine's answer has each of its paths in the web's form, at any depth", () => {
  const said = {
    cwd: 'C:\\Users\\me\\app',
    agents: [{ cwd: 'c:/w', session: { value: '\\\\?\\C:\\x.jsonl' } }],
    n: 3,
    text: 'see C:\\x',
    rel: 'src\\a.ts',
  }
  expect(wirePaths(said)).toEqual({
    cwd: 'C:/Users/me/app',
    agents: [{ cwd: 'C:/w', session: { value: 'C:/x.jsonl' } }],
    n: 3,
    text: 'see C:\\x',
    rel: 'src\\a.ts',
  })
})

test("a Windows machine's text is left as it is: only a string that is a path is one", () => {
  const screen = 'C:\\Users\\me>dir\n  regex \\d+'
  const prompt = 'C:\\Users\\me>'
  expect(wirePaths({ screen, prompt, title: 'C:\\WINDOWS\\system32\\cmd.exe' })).toEqual({
    screen,
    prompt,
    title: 'C:/WINDOWS/system32/cmd.exe',
  })
  expect(wirePaths('\\\\host\\share\\a b.md')).toBe('//host/share/a b.md')
})

test("an absolute path is in the web's form: a Windows machine's own is none until it is brought to it", () => {
  expect(isAbsPath('C:\\x')).toBe(false)
  expect(isAbsPath('c:/x')).toBe(false)
  expect(isAbsPath(toWire('c:\\x'))).toBe(true)
  expect(trimSlash('a:')).toBe('a:')
})
