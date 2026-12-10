import { describe, expect, it } from 'vitest'
import { isFallback, shortPane, shownName, subOf } from './agent-name'

describe('agent names', () => {
  it('shortens a pane id, and leaves one it does not know as it is', () => {
    expect(shortPane('w1A:p1')).toBe('1A')
    expect(shortPane('w1A:p2')).toBe('1A:2')
    expect(shortPane('pane-7')).toBe('pane-7')
  })

  it('calls an agent by its role, else its task, else its herdr name, else its kind and pane', () => {
    expect(shownName('Euler', 'Fix login', 'claude-x', 'claude', 'w1A:p1')).toBe('Euler')
    expect(shownName(undefined, 'Fix login', 'claude-x', 'claude', 'w1A:p1')).toBe('Fix login')
    expect(shownName(undefined, undefined, 'claude-x', 'claude', 'w1A:p1')).toBe('claude-x')
    expect(shownName(undefined, undefined, undefined, 'codex', 'w1A:p1')).toBe('codex · 1A')
    expect(shownName(undefined, undefined, undefined, undefined, 'w1A:p1')).toBe('agent · 1A')
  })

  it('goes by its kind and pane with no role, task or herdr name, and has its task beside its role', () => {
    expect(isFallback({})).toBe(true)
    expect(isFallback({ herdrName: 'fix-login' })).toBe(false)
    expect(isFallback({ title: 'Fix login' })).toBe(false)
    expect(isFallback({ role: { name: 'Euler' } })).toBe(false)
    expect(subOf({ role: { name: 'Euler' }, title: 'Fix login' })).toBe('Fix login')
    expect(subOf({ title: 'Fix login' })).toBeUndefined()
  })
})
