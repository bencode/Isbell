// A text file as source, read-only: line numbers, folding, search, and colours by its name, the
// grammar fetched the first time a language is shown; the lines it is opened at, marked. Only what is
// on screen is drawn, so a large file stays smooth.

import { LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { openSearchPanel, search } from '@codemirror/search'
import { Compartment, EditorState, type Extension, RangeSet, type Text } from '@codemirror/state'
import { Decoration, GutterMarker, gutterLineClass } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { basicSetup, EditorView } from 'codemirror'
import { type Ref, use, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import type { Lines } from '../../../model/files/lines'
import styles from './code.module.scss'

export type CodeRendererHandle = { openSearch(): void }

/** Lines measured in a fallback font keep those heights in the gutter, so the editor waits for its
 * font, plain and in the weight highlighted names are drawn in: on a first visit, as a share's
 * reader's always is, they come after the page. */
const codeFont: Promise<unknown> = Promise.all(
  ['400', '600'].map(weight => document.fonts.load(`${weight} 12.5px "IBM Plex Mono"`)),
).catch((err: unknown) => console.warn('the code font did not load; using a fallback', err))

type Props = {
  text: string
  name: string
  wrap: boolean
  /** The label of the text, and the search panel's words by CodeMirror's English ones. */
  labels: { source: string; phrases: Record<string, string> }
  /** Where the text is scrolled to each time it shows, and where it has been scrolled to; `jump`,
   * whether it shows at `lines` this time rather than where it was. */
  scroll: { at: () => number; onScroll: (top: number) => void; jump: (lines: Lines) => boolean }
  /** The lines marked, if any. */
  lines?: Lines | undefined
  ref?: Ref<CodeRendererHandle>
}

/** The grammar for `name`, or none when no grammar claims it. */
const grammarFor = async (name: string): Promise<Extension> => {
  const { languages } = await import('@codemirror/language-data')
  return (await LanguageDescription.matchFilename(languages, name)?.load()) ?? []
}

const wrapping = (wrap: boolean): Extension => (wrap ? EditorView.lineWrapping : [])

const MARKED = 'cm-marked'
const markedLine = Decoration.line({ class: MARKED })
const markedNumber = new (class extends GutterMarker {
  override elementClass = MARKED
})()

/** `lines` within the text's own: a line past its end is its last. */
const within = (doc: Text, { from, to }: Lines) => ({
  from: Math.min(from, doc.lines),
  to: Math.min(to, doc.lines),
})

/** The lines marked, in the text and by their numbers. */
function marked(doc: Text, lines: Lines): Extension {
  const { from, to } = within(doc, lines)
  const starts = Array.from({ length: to - from + 1 }, (_, i) => doc.line(from + i).from)
  return [
    EditorView.decorations.of(Decoration.set(starts.map(at => markedLine.range(at)))),
    gutterLineClass.of(RangeSet.of(starts.map(at => markedNumber.range(at)))),
  ]
}

export function CodeRenderer({ text, name, wrap, labels, scroll, lines, ref }: Props) {
  use(codeFont)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const parts = useRef({ wrap: new Compartment(), grammar: new Compartment() })
  // Read when the view is made; later changes go through the effects below.
  const first = useRef({ wrap, labels, scroll, lines })
  first.current.lines = lines
  // Other lines make the view again, marking them and going to them.
  const linesKey = lines ? `${lines.from}-${lines.to}` : ''

  useImperativeHandle(ref, () => ({
    openSearch: () => {
      if (view.current) openSearchPanel(view.current)
    },
  }))

  // A renderer is mounted for one read of one file, so the view is made once, with the text there
  // at once to scroll back to; the colours come in when the grammar arrives.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the lines are read through `first`, by their key
  useLayoutEffect(() => {
    const parent = host.current
    if (!parent) return
    const { wrap, labels, scroll, lines } = first.current
    const doc = EditorState.create({ doc: text }).doc
    const made = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [
          basicSetup,
          // Under the header, where the button that opens it is.
          search({ top: true }),
          syntaxHighlighting(classHighlighter),
          EditorState.readOnly.of(true),
          EditorState.phrases.of(labels.phrases),
          // No keyboard coming up on a phone for a text that cannot be typed in.
          EditorView.contentAttributes.of({ 'aria-label': labels.source, inputmode: 'none' }),
          parts.current.wrap.of(wrapping(wrap)),
          parts.current.grammar.of([]),
          lines ? marked(doc, lines) : [],
        ],
      }),
    })
    view.current = made
    if (lines && scroll.jump(lines)) {
      // A third of the way down, with what leads to them above.
      const at = doc.line(within(doc, lines).from).from
      made.dispatch({
        effects: EditorView.scrollIntoView(at, {
          y: 'start',
          yMargin: Math.min(made.scrollDOM.clientHeight, window.innerHeight) / 3,
        }),
      })
    } else {
      // Its lines' heights are guesses until measured; set before then, the same pixels land lower.
      const top = scroll.at()
      made.requestMeasure({
        read: () => null,
        write: () => {
          made.scrollDOM.scrollTop = top
        },
      })
    }
    const onScroll = () => scroll.onScroll(made.scrollDOM.scrollTop)
    made.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    let live = true
    grammarFor(name).then(
      grammar => {
        if (live) made.dispatch({ effects: parts.current.grammar.reconfigure(grammar) })
      },
      (err: unknown) => console.warn('could not load the grammar; the text stays plain', name, err),
    )
    return () => {
      live = false
      made.scrollDOM.removeEventListener('scroll', onScroll)
      made.destroy()
      view.current = null
    }
  }, [text, name, linesKey])

  useEffect(() => {
    view.current?.dispatch({ effects: parts.current.wrap.reconfigure(wrapping(wrap)) })
  }, [wrap])

  return <div ref={host} className={styles.code} />
}
