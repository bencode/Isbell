import { describe, expect, test } from 'vitest'
import { addressTo, skillsOf } from './address'

const at = (pathname: string, search = '') => ({ pathname, search })

describe('addressTo', () => {
  test('an address of a file opens it in a tab, with the tree at its directory', () => {
    expect(addressTo(at('/p/k/files/docs/a%20b.md'), null, undefined)).toBe(
      '/p/k/files/docs/?tab=file/k/docs/a%20b.md',
    )
    expect(addressTo(at('/p/k@w:1/files/a.md'), null, undefined)).toBe(
      '/p/k@w:1/files?tab=file/k%40w%3A1/a.md',
    )
  })

  test('the lines a file is opened at go with its tab', () => {
    expect(addressTo(at('/p/k/files/src/a.ts', '?line=3-9'), null, undefined)).toBe(
      '/p/k/files/src/?line=3-9&tab=file/k/src/a.ts',
    )
  })

  test('a file outside the project opens in a tab of the project', () => {
    expect(addressTo(at('/p/k/outside/tmp/a%20b.md', '?line=3'), null, undefined)).toBe(
      '/p/k?line=3&tab=outside/k/tmp/a%20b.md',
    )
    expect(addressTo(at('/p/k/outside/~/a.md'), null, undefined)).toBe('/p/k?tab=outside/k/~/a.md')
  })

  test('an address of a directory stays', () => {
    expect(addressTo(at('/p/k/files/docs/'), null, undefined)).toBeUndefined()
    expect(addressTo(at('/p/k/files'), null, undefined)).toBeUndefined()
  })

  test('with a tab open, what was shown stays shown wherever the address goes', () => {
    expect(addressTo(at('/p/k'), null, { id: 'file/k/a.md', query: '' })).toBe('/p/k?tab=file/k/a.md')
    expect(addressTo(at('/p/k'), null, { id: 'session/m/p', query: 'view=terminal' })).toBe(
      '/p/k?view=terminal&tab=session/m/p',
    )
    const shown = { id: 'file/k/b.md', query: '' }
    expect(addressTo(at('/p/k', '?tab=file/k/b.md'), 'file/k/b.md', shown)).toBeUndefined()
  })
})

describe('skillsOf', () => {
  test('matches a project skills address', () => {
    expect(skillsOf('/p/m1:app/skills')?.key).toBe('m1:app')
    expect(skillsOf('/p/m1:app/files')).toBeUndefined()
    expect(skillsOf('/p/m1:app')).toBeUndefined()
  })
})
