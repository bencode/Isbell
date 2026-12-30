import { expect, test } from 'vitest'
import { type Sent, unrecorded } from './sent'
import type { ChatTurn } from './types'

const asked = (id: string, text: string): ChatTurn => ({
  id,
  you: { text, images: [], data: [] },
  at: 0,
  items: [],
})
const sent = (text: string, after: Sent['after']): Sent => ({ text, at: 0, sending: false, after })

test('what was sent before the agent took it, then with more, is recorded as one question', () => {
  const both = [sent('hi', undefined), sent('你可以用吗？', undefined)]
  expect(unrecorded(both, [asked('u1', 'hi你可以用吗？')])).toEqual([])
})

test('what the record asks as it was sent is recorded', () => {
  expect(unrecorded([sent('a', undefined)], [asked('u1', 'a')])).toEqual([])
})

test('what the record has before the agent is known to have taken it is not shown twice', () => {
  const b = { ...sent('b', 'u1'), sending: true }
  expect(unrecorded([b], [asked('u1', 'a')])).toEqual([b])
  expect(unrecorded([b], [asked('u1', 'a'), asked('u2', 'b')])).toEqual([])
})

test('what no question after it holds waits for the record', () => {
  const b = sent('b', 'u1')
  expect(unrecorded([b], [asked('u1', 'a')])).toEqual([b])
})
