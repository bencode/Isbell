// How the parts of a document render: links and images as the caller says, tables
// that scroll sideways, and Mermaid fences drawn as diagrams (loaded the first time one appears).

import {
  Children,
  createContext,
  isValidElement,
  lazy,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  Suspense,
  useContext,
} from 'react'
import type { Components } from 'react-markdown'
import type { AssetPreviewLabels } from '../../asset-preview'
import { ErrorBoundary } from '../../error-boundary'
import type { DiagramLabels } from '../mermaid/diagram'
import { DocImage, type MarkdownImage } from './doc-image'
import styles from './markdown.module.scss'

/** How one link behaves: jump within the document, open in a new tab, open in the app, or nothing. */
export type MarkdownLink =
  | { kind: 'anchor'; id: string }
  | { kind: 'external' }
  /** Shown with `href`; a plain click calls `open`, a modified one is the browser's. */
  | { kind: 'internal'; href: string; open: () => void }
  | { kind: 'inert' }

export type MarkdownLabels = {
  outline: string
  closeOutline: string
  image: (alt: string) => string
  diagram: DiagramLabels
}

const MermaidDiagram = lazy(() => import('../mermaid/diagram').then(m => ({ default: m.MermaidDiagram })))

/** True inside an interactive link so nested images stay plain <img> and keep link navigation. */
const InsideLink = createContext(false)

function MdImage({
  image,
  alt,
  placeholder,
  preview,
}: {
  image: MarkdownImage
  alt: string
  placeholder: string
  preview: AssetPreviewLabels
}) {
  const insideLink = useContext(InsideLink)
  return (
    <DocImage image={image} alt={alt} placeholder={placeholder} preview={preview} insideLink={insideLink} />
  )
}

export function blocks({
  link,
  image,
  labels,
  jump,
}: {
  link: (href: string) => MarkdownLink
  image: (src: string) => MarkdownImage
  labels: MarkdownLabels
  jump: (id: string) => void
}): Components {
  return {
    a: ({ href = '', children }) => (
      <DocLink link={link(href)} href={href} jump={jump}>
        {children}
      </DocLink>
    ),
    img: ({ src, alt = '' }) => (
      <MdImage
        image={image(typeof src === 'string' ? src : '')}
        alt={alt}
        placeholder={labels.image(alt)}
        preview={labels.diagram}
      />
    ),
    table: ({ node: _node, ...props }) => (
      <div className={styles.table}>
        <table {...props} />
      </div>
    ),
    pre: ({ node: _node, children, ...props }) => {
      const block = <pre {...props}>{children}</pre>
      const source = mermaidSource(children)
      return source === undefined ? block : <Diagram source={source} labels={labels} block={block} />
    },
  }
}

/** The source of a ```mermaid fence, or undefined for any other block. */
function mermaidSource(children: ReactNode): string | undefined {
  const code = Children.toArray(children).find(isValidElement) as
    | ReactElement<{ className?: string; children?: ReactNode }>
    | undefined
  if (!code?.props.className?.split(' ').includes('language-mermaid')) return undefined
  return Children.toArray(code.props.children).join('').replace(/\n$/, '')
}

function Diagram({
  source,
  labels,
  block,
}: {
  source: string
  labels: MarkdownLabels
  /** The fence as code, shown while drawing and when a diagram cannot be drawn. */
  block: ReactNode
}) {
  const note = (text: string) => <p className="m-0 mb-2 text-[0.85em] text-faint">{text}</p>
  return (
    // Keeps a document readable when the diagram code fails to load.
    <ErrorBoundary
      fallback={
        <figure data-wide className="m-0">
          {note(labels.diagram.failed)}
          {block}
        </figure>
      }
    >
      <Suspense
        fallback={
          <figure data-wide className="m-0">
            {note(labels.diagram.drawing)}
            {block}
          </figure>
        }
      >
        <MermaidDiagram source={source} labels={labels.diagram}>
          {block}
        </MermaidDiagram>
      </Suspense>
    </ErrorBoundary>
  )
}

const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

function DocLink({
  link,
  href,
  jump,
  children,
}: {
  link: MarkdownLink
  href: string
  jump: (id: string) => void
  children?: ReactNode
}) {
  const body = <InsideLink.Provider value={true}>{children}</InsideLink.Provider>
  if (link.kind === 'anchor')
    return (
      <a
        href={`#${link.id}`}
        onClick={e => {
          // The address holds the file, not a heading.
          e.preventDefault()
          jump(link.id)
        }}
      >
        {body}
      </a>
    )
  if (link.kind === 'external')
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {body}
      </a>
    )
  if (link.kind === 'internal')
    return (
      <a
        href={link.href}
        onClick={e => {
          if (!plain(e)) return
          e.preventDefault()
          link.open()
        }}
      >
        {body}
      </a>
    )
  return <span title={href}>{children}</span>
}
