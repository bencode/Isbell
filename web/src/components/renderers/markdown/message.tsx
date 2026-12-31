// A message an agent wrote, in Markdown as GitHub renders it (tables, task lists, highlighted code),
// and its formulas: set in the chat's own type, its code blocks copyable, its raw HTML dropped. What
// its links do, and how plain words become links (to the paths they name), is the caller's to say.

import { Check, Copy } from 'lucide-react'
import { Children, type ComponentType, isValidElement, type ReactNode, useMemo, useState } from 'react'
import ReactMarkdown, { type Components, defaultUrlTransform, type Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { languages, PLAIN } from './languages'
import code from './markdown.module.scss'
import { chatMath, loadedMath, mayHaveChatMath } from './math'
import styles from './message.module.scss'

export type MessageLabels = { copy: string; copied: string }

const REHYPE: NonNullable<Options['rehypePlugins']> = [
  [rehypeHighlight, { detect: false, languages, plainText: PLAIN }],
]
// A formula written wrong shows as written, in red. One can hold no link or picture, as KaTeX trusts
// nothing unless told to, nor anything larger than this, in em.
const KATEX = { strict: 'ignore', errorColor: 'var(--danger)', maxSize: 20 } as const
// A `file:` address names a file on the agent's machine, which the caller may open; the rest are
// kept to the safe ones.
const urlTransform = (url: string) => (/^file:/i.test(url) ? url : defaultUrlTransform(url))

/** The words in a node and those inside it, as they read. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

export function MessageMarkdown({
  text,
  Link,
  Words,
  labels,
}: {
  text: string
  /** A link in it, to the address as written. This and `Words` are components, not functions: what they
   * go by they read themselves, so the Markdown is made again only for its own text. */
  Link: ComponentType<{ href: string; children: ReactNode }>
  /** The plain words in a paragraph, list item, table cell or inline code, as they show. */
  Words: ComponentType<{ text: string }>
  labels: MessageLabels
}) {
  const components = useMemo<Components>(() => {
    const inWords = (children: ReactNode) =>
      Children.map(children, child => (typeof child === 'string' ? <Words text={child} /> : child))
    return {
      a: ({ href = '', children }) => <Link href={href}>{children}</Link>,
      p: ({ children }) => <p>{inWords(children)}</p>,
      li: ({ children, className }) => <li className={className}>{inWords(children)}</li>,
      td: ({ children }) => <td>{inWords(children)}</td>,
      // A fence's code is highlighted and named by its language; code in a line reads as words.
      code: ({ className, children }) =>
        className ? <code className={className}>{children}</code> : <code>{inWords(children)}</code>,
      pre: ({ children }) => <CodeBlock labels={labels}>{children}</CodeBlock>,
      table: ({ children }) => (
        <div className={styles.table}>
          <table>{children}</table>
        </div>
      ),
      // Images an agent names are on its machine, not here: their words stand in.
      img: ({ alt }) => (alt ? <span>{alt}</span> : null),
    }
  }, [Link, Words, labels])
  // Known by message, so that the plugins, once loaded, have only those with a formula rendered again.
  const hasMath = useMemo(() => mayHaveChatMath(text), [text])
  const math = hasMath ? loadedMath() : undefined
  const rendered = useMemo(
    () => (
      <ReactMarkdown
        remarkPlugins={math ? [remarkGfm, [math.remark, { singleDollarTextMath: false }]] : [remarkGfm]}
        rehypePlugins={math ? [[math.rehype, KATEX], ...REHYPE] : REHYPE}
        components={components}
        urlTransform={urlTransform}
        skipHtml
      >
        {math ? chatMath(text) : text}
      </ReactMarkdown>
    ),
    [text, math, components],
  )
  return <div className={`${styles.message} ${code.reader}`}>{rendered}</div>
}

function CodeBlock({ labels, children }: { labels: MessageLabels; children: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const inner = Children.toArray(children).find(isValidElement<{ className?: string }>)
  const language = /language-([\w+-]+)/.exec(inner?.props.className ?? '')?.[1]
  const copy = () =>
    navigator.clipboard.writeText(textOf(children).replace(/\n$/, '')).then(
      () => setCopied(true),
      (err: unknown) => console.error('could not copy', err),
    )
  return (
    <div className={styles.code}>
      <div className={styles.codeHead}>
        <span>{language ?? ''}</span>
        <button type="button" onClick={copy} onBlur={() => setCopied(false)} className={styles.copy}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? labels.copied : labels.copy}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}
