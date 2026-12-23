import { expect, it } from 'vitest'
import type { Key } from './en'
import { messages } from './index'

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(m => m[0]).sort()

it('fills the same placeholders in every language', () => {
  const differ = (Object.keys(messages.en) as Key[]).filter(
    key => String(placeholders(messages.en[key])) !== String(placeholders(messages.zh[key])),
  )
  expect(differ).toEqual([])
})
