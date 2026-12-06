import { describe, expect, test } from 'vitest'
import { splitFrontmatter } from './frontmatter'

describe('splitFrontmatter', () => {
  test('extracts YAML frontmatter with key-value entries', () => {
    const doc = '---\nname: bcd-review\ndescription: Code review\n---\n# Title\n\nBody'
    expect(splitFrontmatter(doc)).toEqual({
      frontmatter: 'name: bcd-review\ndescription: Code review',
      body: '# Title\n\nBody',
    })
  })

  test('ignores leading horizontal rules without YAML keys', () => {
    const doc = '---\njust a paragraph\n---\n# Title'
    expect(splitFrontmatter(doc)).toEqual({ frontmatter: null, body: doc })
  })

  test('leaves plain markdown unchanged', () => {
    const doc = '# Title\n\nSome text'
    expect(splitFrontmatter(doc)).toEqual({ frontmatter: null, body: doc })
  })
})
