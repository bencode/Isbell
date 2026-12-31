// remark-math renders display math as a block only when its `$$` fences stand on their own lines,
// and knows nothing of LaTeX's `\[…\]` and `\(…\)`. Agents write all of these, so each is rewritten
// into the form remark-math reads. Code is split out first and kept as written, so a regex with
// `\(` in it is never touched.

import { useSyncExternalStore } from 'react'

// Fenced and inline code, captured, so splitting keeps it at the odd indices.
const CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g

/** Display math as a `$$` block of its own. */
const fence = (math: string) => `\n\n$$\n${math.trim()}\n$$\n\n`

const rewrite = (prose: string) =>
  prose
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, math: string) => fence(math))
    .replace(/\$\$([^\n]+?)\$\$/g, (_, math: string) => fence(math))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, math: string) => `$${math}$`)

export const normalizeMath = (text: string) =>
  text
    .split(CODE)
    .map((part, i) => (i % 2 === 0 ? rewrite(part) : part))
    .join('')

// A chat is held to more: an agent also writes `$HOME`, prices, tables, and formulas in list items.
// Each form is of a length, so that one never closed is not looked for to the end; a blank line or
// a backtick ends it too.
const FORMULA = [
  /(?<!\\)\\\((?<round>(?:[^`\n]|\n(?![^\S\n]*\n)){1,200}?)\\\)/,
  /(?<![A-Za-z0-9$\\])\$(?![\s{$])(?<single>[^$`\n]{1,200})(?<![\s\\])\$(?![A-Za-z0-9$])/,
  /(?<!\\)\\\[(?<square>(?:[^`\n]|\n(?![^\S\n]*\n)){1,2000}?)\\\]/,
  /(?<!\\)\$\$(?<double>(?:[^`\n]|\n(?![^\S\n]*\n)){1,2000}?)\$\$/,
]
// Passed over: a fence, to the end when it is never closed; code in a line; a link's address.
const WRITTEN = [
  /(?<![^\n])(?:[^\S\n]|>|[-*+][^\S\n]|\d+[.)][^\S\n])*(?<fence>`{3,}(?![^\n]*`)|~{3,})[\s\S]*?(?:\n[^\S\n>]*(?:>[^\S\n]*)*\k<fence>[`~]*[^\S\n]*(?![^\n])|$)/,
  /(?<!`)(?<tick>`{1,3})(?!`)(?:[^\n]|\n(?![^\S\n]*\n)){1,2000}?(?<!`)\k<tick>(?!`)/,
  /\]\([^\s()]*\)|https?:\/\/[^\s<>()"'，。；、）】]+/,
]
const anyOf = (forms: RegExp[], flags = '') => new RegExp(forms.map(form => form.source).join('|'), flags)
const MAY_HAVE = anyOf([...FORMULA, /```math\b/])
const CHAT = anyOf([...WRITTEN, ...FORMULA, /(?<!\\)\$\$/], 'g')

/** Whether a chat's `text` may have a formula: one in code is a false alarm. */
export const mayHaveChatMath = (text: string) => MAY_HAVE.test(text)

/** A formula in a line, as remark-math reads it with `singleDollarTextMath` off. */
const inLine = (math: string) => `$$${math.trim().replace(/\s*\n\s*/g, ' ')}$$`

/** A formula as a block of the list item or quote it is in, `line` being what is before it on its
 * line. A table's cell, a heading and bold words hold no block. */
function inBlock(math: string, line: string) {
  const inBold = line.split('**').length % 2 === 0
  if (inBold || /(?<!\\)\||^\s*#{1,6}\s/.test(line)) return inLine(math)
  const [own = '', quote = '', item = ''] =
    /^((?:[^\S\n]*>)*[^\S\n]*)((?:[-*+]|\d+[.)])[^\S\n]+)?/.exec(line) ?? []
  const lead = quote + ' '.repeat(item.length)
  const lines = math
    .split('\n')
    .map(l => (quote.includes('>') ? l.replace(/^(?:\s*>)+/, '') : l).trim())
    .filter(Boolean)
  const apart = `\n${quote}\n${lead}`
  const block = ['$$', ...lines, '$$'].join(`\n${lead}`)
  return `${line === own ? '' : apart}${block}${apart}`
}

/** A chat's `text` with its formulas as remark-math reads them, all in `$$`, and a `$$` that is not
 * part of one kept as written. Code and addresses are untouched. */
export const chatMath = (text: string) =>
  text.replace(CHAT, (all: string, ...rest) => {
    const { round, single, square, double } = rest.at(-1) as Record<string, string | undefined>
    const at = rest.at(-3) as number
    const inline = round ?? single
    if (inline?.trim()) return inLine(inline)
    const block = square ?? double
    if (block?.trim()) return inBlock(block, text.slice(text.lastIndexOf('\n', at - 1) + 1, at))
    return all.startsWith('$$') ? all.replaceAll('$', '\\$') : all
  })

export type MathPlugins = {
  remark: typeof import('remark-math').default
  rehype: typeof import('rehype-katex').default
}

let loading: Promise<MathPlugins> | undefined
let loaded: MathPlugins | undefined
let failed = false
const listeners = new Set<() => void>()

/** The math plugins and KaTeX's styles, fetched the first time a document has math. Once that failed
 * it stays so, as a component waiting on this would ask for ever. A caller who asks `again` tries anew,
 * and leaves no failure to the others. */
export const mathPlugins = (again = false) => {
  if (again && failed) {
    loading = undefined
    failed = false
  }
  loading ??= Promise.all([
    import('remark-math'),
    import('rehype-katex'),
    import('katex/dist/katex.min.css'),
  ]).then(
    ([remark, rehype]) => {
      loaded = { remark: remark.default, rehype: rehype.default }
      for (const listener of listeners) listener()
      return loaded
    },
    (err: unknown) => {
      failed = !again
      if (again) loading = undefined
      throw err
    },
  )
  return loading
}

/** The math plugins, once they are fetched. */
export const loadedMath = () => loaded

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The same, for what shows already when they come. */
export const useLoadedMath = () => useSyncExternalStore(subscribe, loadedMath)

/** Whether `text` may hold math: anything with a `$`, `\(` or `\[`. A false alarm only costs the
 * fetch. */
export const mayHaveMath = (text: string) => /\$|\\\(|\\\[/.test(text)
