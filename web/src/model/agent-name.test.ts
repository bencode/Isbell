import { describe, expect, it } from 'vitest'
import { isFallback, shortPane, shownName } from './agent-name'

describe('agent names', () => {
  it('shortens a pane id, and leaves one it does not know as it is', () => {
    expect(shortPane('w1A:p1')).toBe('1A')
    expect(shortPane('w1A:p2')).toBe('1A:2')
    expect(shortPane('pane-7')).toBe('pane-7')
  })

  it('calls a tab by its title, else its herdr name, else its kind and pane', () => {
    expect(shownName('Fix login', 'claude-x', 'claude', 'w1A:p1')).toBe('Fix login')
    expect(shownName(undefined, 'claude-x', 'claude', 'w1A:p1')).toBe('claude-x')
    expect(shownName(undefined, undefined, 'codex', 'w1A:p1')).toBe('codex · 1A')
    expect(shownName(undefined, undefined, undefined, 'w1A:p1')).toBe('agent · 1A')
  })

  it('goes by its kind and pane with no title or herdr name', () => {
    expect(isFallback({})).toBe(true)
    expect(isFallback({ herdrName: 'fix-login' })).toBe(false)
    expect(isFallback({ title: 'Fix login' })).toBe(false)
  })
})
