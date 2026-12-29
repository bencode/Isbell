import { describe, expect, test } from 'vitest'
import { aboutMessage, feed, type Message, parseLink, parseMessages } from './messages'

const message = (id: number, time: number, replies: number[] = []): Message => ({
  id,
  time,
  kind: 'info',
  title: `M${id}`,
  replies: replies.map(at => ({ time: at, text: 'again' })),
  choices: [],
})

describe('parseMessages', () => {
  test('reads what the CLI writes, with no replies as none', () => {
    const text = JSON.stringify({
      version: 1,
      last: 2,
      messages: [
        {
          id: 2,
          time: 5,
          kind: 'ask',
          title: 'Open a PR?',
          task: 9,
          link: 'session:pi:a',
          from: { agent: 'pi', session: 'a', pane: 'w1:p1', role: '高斯', dir: '/w' },
          replies: [{ time: 6, text: 'Yes', role: '达芬奇' }],
        },
        { id: 1, time: 3, kind: 'info', text: 'Backed up' },
      ],
    })
    const book = parseMessages(text)
    expect(book?.messages.map(m => [m.id, m.replies.length])).toEqual([
      [2, 1],
      [1, 0],
    ])
    expect(book?.messages[0]?.from?.role).toBe('高斯')
    expect(book?.messages[0]?.choices).toEqual([])
  })

  test('reads standalone message choices and rejects malformed choices', () => {
    const text = JSON.stringify({
      version: 1,
      last: 1,
      messages: [
        {
          id: 1,
          time: 3,
          kind: 'ask',
          title: 'Deploy?',
          choices: [{ label: 'Deploy', prompt: 'Run deploy' }, { label: 'Hold' }],
        },
      ],
    })
    expect(parseMessages(text)?.messages[0]?.choices).toEqual([
      { label: 'Deploy', prompt: 'Run deploy' },
      { label: 'Hold' },
    ])
    const bad = '{"version":1,"messages":[{"id":1,"time":1,"kind":"ask","title":"x","choices":["bad"]}]}'
    expect(parseMessages(bad)).toBeUndefined()
  })

  test.each([
    ['not JSON', '{'],
    ['another version', '{"version":2,"messages":[]}'],
    ['a kind it does not know', '{"version":1,"messages":[{"id":1,"time":1,"kind":"urgent","title":"x"}]}'],
    [
      'a reply with no text',
      '{"version":1,"messages":[{"id":1,"time":1,"kind":"info","replies":[{"time":2}]}]}',
    ],
  ])('%s is no messages', (_, text) => {
    expect(parseMessages(text)).toBeUndefined()
  })
})

test('the messages of every machine, the latest active first: a reply brings one up', () => {
  const items = [
    { mid: 'a', message: message(3, 30) },
    { mid: 'a', message: message(1, 10, [40]) },
    { mid: 'b', message: message(2, 20) },
  ]
  expect(feed(items).map(({ mid, message }) => `${mid}/M${message.id}`)).toEqual(['a/M1', 'a/M3', 'b/M2'])
})

test('questions first, then warnings, then the rest, each the latest active first', () => {
  const items = (
    [
      [1, 'done', 60],
      [2, 'warn', 10],
      [3, 'ask', 20],
      [4, 'info', 50],
      [5, 'ask', 30],
      [6, 'warn', 40],
    ] as const
  ).map(([id, kind, time]) => ({ message: { ...message(id, time), kind } }))
  expect(feed(items).map(({ message }) => message.id)).toEqual([5, 3, 6, 2, 1, 4])
})

test.each([
  ['Go on', '[isbell message: M12] Go on'],
  ['one\ntwo', '[isbell message: M12] one\ntwo'],
  ['1/2 of it', '[isbell message: M12] 1/2 of it'],
  ['', '[isbell message: M12]'],
  ['/clear', '/clear'],
  ['!ls', '!ls'],
])('%j in answer to a message', (words, told) => {
  expect(aboutMessage(12, words)).toBe(told)
})

test.each([
  ['session:pi:01a1-ba21', { kind: 'session', agent: 'pi', id: '01a1-ba21' }],
  ['file:/w/notes.md', { kind: 'file', path: '/w/notes.md' }],
  ['project:/w', { kind: 'project', path: '/w' }],
  ['file:notes.md', undefined],
  ['session:pi', undefined],
  ['https://example.com', undefined],
])('the link %s', (link, found) => {
  expect(parseLink(link)).toEqual(found)
})

test("a Windows machine's link names its file as the web reads it", () => {
  expect(parseLink('file:C:\\Users\\me\\a.md')).toEqual({ kind: 'file', path: 'C:/Users/me/a.md' })
  expect(parseLink('project:C:/w/app')).toEqual({ kind: 'project', path: 'C:/w/app' })
  expect(parseLink('file:/srv/a\\b.md')).toEqual({ kind: 'file', path: '/srv/a\\b.md' })
})
