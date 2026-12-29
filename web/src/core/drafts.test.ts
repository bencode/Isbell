import { beforeEach, describe, expect, test, vi } from 'vitest'

const DAY = 24 * 60 * 60 * 1000
const kept: Record<string, string> = {}

/** The module as a page just opened has it: nothing in memory, only what was written down. */
async function openPage() {
  vi.resetModules()
  return import('./drafts')
}

beforeEach(() => {
  for (const key of Object.keys(kept)) delete kept[key]
  // Its keys are listed as its own properties, as the browser's are.
  const store = Object.create(
    {
      getItem: (k: string) => kept[k] ?? null,
      setItem: (k: string, v: string) => {
        kept[k] = v
      },
      removeItem: (k: string) => {
        delete kept[k]
      },
    },
    {},
  )
  vi.stubGlobal(
    'localStorage',
    new Proxy(store, {
      ownKeys: () => Object.keys(kept),
      getOwnPropertyDescriptor: (_, k) =>
        String(k) in kept ? { value: kept[String(k)], enumerable: true, configurable: true } : undefined,
    }),
  )
})

const file = { id: 1, name: 'a.png', size: 9, sent: 9, path: '/tmp/a.png' }

describe('drafts', () => {
  test('each pane keeps its own, a page opened again included', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: 'to Hertz' }))
    page.changeDraft('m/w2:p1', () => ({ text: 'to Gauss', files: [file] }))
    expect(page.draftOf('m/w1:p1').text).toBe('to Hertz')

    const again = await openPage()
    expect(again.draftOf('m/w1:p1')).toEqual({ text: 'to Hertz', files: [] })
    expect(again.draftOf('m/w2:p1')).toMatchObject({
      text: 'to Gauss',
      files: [{ name: 'a.png', path: '/tmp/a.png' }],
    })
    expect(again.draftOf('m/w3:p1')).toEqual({ text: '', files: [] })
  })

  test('a file on its way, or refused, is not written down', async () => {
    const page = await openPage()
    const { path: _, ...going } = file
    page.changeDraft('m/w1:p1', () => ({
      text: 'see',
      files: [going, { ...going, id: 2, error: 'too large' }],
    }))
    expect(page.draftOf('m/w1:p1').files).toHaveLength(2)
    expect((await openPage()).draftOf('m/w1:p1')).toEqual({ text: 'see', files: [] })
  })

  test('an image is held to be shown by, and not written down', async () => {
    const page = await openPage()
    const image = new File(['png'], 'a.png', { type: 'image/png' })
    page.changeDraft('m/w1:p1', () => ({ files: [{ ...file, image }] }))
    expect(page.draftOf('m/w1:p1').files[0]?.image).toBe(image)
    const [again] = (await openPage()).draftOf('m/w1:p1').files
    expect(again).toMatchObject({ name: 'a.png', path: '/tmp/a.png' })
    expect(again).not.toHaveProperty('image')
  })

  test('once cleared for send, nothing is left of it and new writing starts clean', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: 'first', files: [file] }))
    page.clearDraft('m/w1:p1')
    expect(kept).toEqual({})
    expect(page.draftOf('m/w1:p1')).toEqual({ text: '', files: [] })

    const later = { ...file, id: 2, name: 'b.png' }
    page.changeDraft('m/w1:p1', d => ({ text: `${d.text}second`, files: [...d.files, later] }))
    expect(page.draftOf('m/w1:p1')).toEqual({ text: 'second', files: [later] })
  })

  test('a failed send puts its words and files back when nothing new was written', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: 'first', files: [file] }))
    const sent = page.draftOf('m/w1:p1')
    page.clearDraft('m/w1:p1')
    page.restoreDraft('m/w1:p1', sent)
    expect(page.draftOf('m/w1:p1')).toEqual({ text: 'first', files: [file] })
    expect((await openPage()).draftOf('m/w1:p1')).toMatchObject({
      text: 'first',
      files: [{ name: 'a.png', path: '/tmp/a.png' }],
    })
  })

  test('a failed send puts its words and files back without overwriting what was written since', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: 'first', files: [file] }))
    const sent = page.draftOf('m/w1:p1')
    page.clearDraft('m/w1:p1')
    const later = { ...file, id: 2, name: 'b.png' }
    page.changeDraft('m/w1:p1', () => ({ text: 'second', files: [later] }))
    page.restoreDraft('m/w1:p1', sent)
    expect(page.draftOf('m/w1:p1')).toEqual({ text: 'first\nsecond', files: [file, later] })
  })

  test('restoring a file-only or text-only failed send does not add stray blank lines', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: '', files: [file] }))
    const sentFilesOnly = page.draftOf('m/w1:p1')
    page.clearDraft('m/w1:p1')
    page.changeDraft('m/w1:p1', () => ({ text: 'typed while sending' }))
    page.restoreDraft('m/w1:p1', sentFilesOnly)
    expect(page.draftOf('m/w1:p1')).toEqual({ text: 'typed while sending', files: [file] })

    const later = { ...file, id: 2, name: 'b.png' }
    page.changeDraft('m/w2:p1', () => ({ text: 'sent text', files: [] }))
    const sentTextOnly = page.draftOf('m/w2:p1')
    page.clearDraft('m/w2:p1')
    page.changeDraft('m/w2:p1', () => ({ text: '', files: [later] }))
    page.restoreDraft('m/w2:p1', sentTextOnly)
    expect(page.draftOf('m/w2:p1')).toEqual({ text: 'sent text', files: [later] })
  })

  test('one broken, or unused for a month, goes', async () => {
    const page = await openPage()
    page.changeDraft('m/w1:p1', () => ({ text: 'new' }))
    kept['isbell.draft.m/old'] = JSON.stringify({ text: 'old', files: [], at: Date.now() - 31 * DAY })
    kept['isbell.draft.m/broken'] = '{'
    kept['isbell.prefs'] = '{'
    expect(page.draftOf('m/broken').text).toBe('')
    page.dropOldDrafts()
    expect(Object.keys(kept)).toEqual(['isbell.draft.m/w1:p1', 'isbell.prefs'])
  })
})
