import { describe, expect, it } from 'vitest'
import { lineParam, linesAfter, linesFrom } from './lines'

describe('linesAfter', () => {
  it('reads a line after a colon, its column left out', () => {
    expect(linesAfter('a.ts:42')).toEqual({ from: 42, to: 42 })
    expect(linesAfter('a.ts:42:7')).toEqual({ from: 42, to: 42 })
  })

  it('reads a line or a range as GitHub writes them', () => {
    expect(linesAfter('a.ts#L12')).toEqual({ from: 12, to: 12 })
    expect(linesAfter('a.ts#L12C3')).toEqual({ from: 12, to: 12 })
    expect(linesAfter('a.ts#L3-L9')).toEqual({ from: 3, to: 9 })
    expect(linesAfter('a.ts#L3-9')).toEqual({ from: 3, to: 9 })
    expect(linesAfter('a.ts#L3C1-L9C4')).toEqual({ from: 3, to: 9 })
  })

  it('puts a range written backwards in order, and takes no line 0', () => {
    expect(linesAfter('a.ts#L9-L3')).toEqual({ from: 3, to: 9 })
    expect(linesAfter('a.ts:0')).toBeUndefined()
    expect(linesAfter('a.ts')).toBeUndefined()
  })
})

describe('lineParam and linesFrom', () => {
  it('write the lines into an address and read them back', () => {
    expect(lineParam({ from: 42, to: 42 })).toBe('42')
    expect(lineParam({ from: 3, to: 9 })).toBe('3-9')
    expect(linesFrom('42')).toEqual({ from: 42, to: 42 })
    expect(linesFrom('3-9')).toEqual({ from: 3, to: 9 })
  })

  it('read nothing from no line or a malformed one', () => {
    expect(linesFrom(null)).toBeUndefined()
    expect(linesFrom('')).toBeUndefined()
    expect(linesFrom('x')).toBeUndefined()
    expect(linesFrom('0')).toBeUndefined()
  })
})
