// An xterm attached to a pane through `openTerminal`. Unmounting detaches; the pane keeps
// running.

import { FitAddon } from '@xterm/addon-fit'
import { type IBufferLine, type ILinkHandler, type ILinkProvider, Terminal as XTerm } from '@xterm/xterm'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useSpace } from '../../core/space'
import type { Mention, Perhaps } from '../../model/files/mentions'
import type { Via } from '../../model/space'
import { type BarKey, barKeyBytes, NEW_LINE, terminalKey } from '../../model/term-keys'
import { type Cell, type FindPaths, lineAround, lineLinks } from '../../model/term-links'
import { cellAt, isClick, modifiersOf, type Position, turnWheel } from '../../model/term-pointer'
import { openTerminal, type Terminal } from '../../model/terminal'
import { type ResolvedTerminalTheme, TERMINAL_FONT_SIZE, terminalLook } from '../../model/terminal-appearance'
import { COARSE } from '../../utils/phone'
import { MAC } from '../../utils/shortcuts'
import { useMentions } from './mention-text'

type TerminalState = {
  phase: 'opening' | 'open' | 'ended'
  via?: Via
  /** The pane's size, as the machine reports it. */
  size?: { cols: number; rows: number }
  error?: unknown
}

const FONT = '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace'

/** xterm measures its cells when it opens, so it opens once its font is in. A font that fails to
 * load leaves the fallback, which only changes how the cells look. */
const fontReady: Promise<void> = document.fonts.load('13px "IBM Plex Mono"').then(
  () => undefined,
  err => console.warn('the terminal font did not load; using a fallback', err),
)
/** Resizing the window fires continuously; the pane is resized once it settles. */
const RESIZE_SETTLE_MS = 100
const utf8 = new TextEncoder()

const DEFAULT_APPEARANCE: { theme: ResolvedTerminalTheme; fontSize: number } = {
  theme: 'dark',
  fontSize: TERMINAL_FONT_SIZE.base,
}

/** How the paths on the screen are found, and opened, where the pane's project is known. */
type Links = {
  find: FindPaths
  /** Where a link's address leads in the project, if it does. */
  link: (href: string) => Mention | undefined
  /** Opens it; one that may not be there, once its machine says it is. Asked only then, so that a tap
   * opens it at once: what is not there does nothing. */
  open: (mention: Mention | Perhaps) => void
}

/** A link opens at a tap on a phone or a tablet, elsewhere with ⌘ or Ctrl held, so that a click or
 * a double click still selects. */
const asked = (event: MouseEvent) => COARSE || event.metaKey || event.ctrlKey

const openAddress = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

const cellsOf = (line: IBufferLine, cols: number): Cell[] =>
  Array.from({ length: cols }, (_, x) => {
    const cell = line.getCell(x)
    return { chars: cell?.getChars() ?? '', width: cell?.getWidth() ?? 1 }
  })

/** The links on the buffer's row `y`, counted from 1 as the buffer's rows are not. */
function linksOn(term: XTerm, paths: FindPaths | undefined, y: number) {
  const rowAt = (row: number) => {
    const line = term.buffer.active.getLine(row - 1)
    return line && cellsOf(line, term.cols)
  }
  const { rows, firstY } = lineAround(rowAt, y)
  return lineLinks(rows, firstY, paths).filter(link => link.start.y <= y && y <= link.end.y)
}

/** The web addresses on the screen, and its paths where the pane's project is known, as links that
 * open as they do in chat: at a tap on a phone or a tablet, elsewhere with ⌘ or Ctrl held, so that a
 * click or a double click still selects. An address opens in a new tab. */
function termLinks(term: XTerm, links: RefObject<Links | null>): ILinkProvider {
  return {
    provideLinks(y, callback) {
      callback(
        linksOn(term, links.current?.find, y).map(({ target, start, end }) => ({
          range: { start, end },
          text: target.text,
          activate: event => {
            if (!asked(event)) return
            if (target.kind === 'url') openAddress(target.url)
            else links.current?.open(target.mention)
          },
        })),
      )
    },
  }
}

const within = ({ x, y }: { x: number; y: number }, box: DOMRect) =>
  x >= box.left && x < box.right && y >= box.top && y < box.bottom

/** The links a program writes around its text (OSC 8), as Claude Code does around an address, open
 * as those found on the screen do: a path, or a file: link, into the project; a web address in a new
 * tab; anything else nowhere. xterm's own asks first, then opens an empty tab to send to the address,
 * which some browsers leave empty. */
function writtenLinks(links: RefObject<Links | null>): ILinkHandler {
  return {
    allowNonHttpProtocols: true,
    activate: (event, uri) => {
      if (!asked(event)) return
      const mention = links.current?.link(uri)
      if (mention) links.current?.open(mention)
      else if (/^https?:\/\//i.test(uri)) openAddress(uri)
    },
  }
}

/** Follows one finger drawn over `el`: `drag` gets how far up it went since it last moved, in pixels,
 * and where it is now, and says whether it took the move, for the page not to follow it as well. Two
 * fingers are a pinch, and a tap moves nothing, so it still brings up the keyboard or opens a link.
 * Returns how to stop following. */
function followFinger(el: HTMLElement, drag: (up: number, point: { x: number; y: number }) => boolean) {
  let lastY: number | undefined
  const start = (event: TouchEvent) => {
    lastY = event.touches.length === 1 ? event.touches[0]?.clientY : undefined
  }
  const move = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (lastY === undefined || event.touches.length !== 1 || !finger) return
    const up = lastY - finger.clientY
    lastY = finger.clientY
    if (drag(up, { x: finger.clientX, y: finger.clientY })) event.preventDefault()
  }
  el.addEventListener('touchstart', start, { passive: true })
  el.addEventListener('touchmove', move, { passive: false })
  return () => {
    el.removeEventListener('touchstart', start)
    el.removeEventListener('touchmove', move)
  }
}

/** `agent`: whether one runs in the pane, rather than a shell. `takesKeys`: whether it takes the keys
 * as it opens and shows; on a phone that would bring up the keyboard, which waits to be asked for. */
export function useTerminal(
  el: RefObject<HTMLDivElement | null>,
  mid: string,
  paneId: string,
  agent: boolean,
  takesKeys = true,
  appearance: { theme: ResolvedTerminalTheme; fontSize: number } = DEFAULT_APPEARANCE,
) {
  const space = useSpace()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<TerminalState>({ phase: 'opening' })
  const xterm = useRef<XTerm | null>(null)
  const fitAddon = useRef<FitAddon | null>(null)
  const liveTerm = useRef<Terminal | null>(null)
  const appearanceRef = useRef(appearance)
  appearanceRef.current = appearance
  const agentRef = useRef(agent)
  agentRef.current = agent
  const mentioned = useMentions()
  const navigate = useNavigate()
  const links = useRef<Links | null>(null)
  useEffect(() => {
    links.current = mentioned && {
      find: mentioned.find,
      link: mentioned.link,
      open: async m => {
        const to = 'places' in m ? await mentioned.settle(m) : m
        if (to) navigate(mentioned.href(to))
      },
    }
  }, [mentioned, navigate])

  // Apply theme and font-size changes in place without re-attaching the pane's stream.
  useEffect(() => {
    const term = xterm.current
    if (!term) return
    const look = terminalLook(appearance.theme)
    term.options.minimumContrastRatio = look.minimumContrastRatio
    term.options.theme = look.palette
    if (term.options.fontSize !== appearance.fontSize) {
      term.options.fontSize = appearance.fontSize
      const host = el.current
      if (host && host.clientWidth > 0) {
        fitAddon.current?.fit()
        liveTerm.current?.resize(term.cols, term.rows)
      }
    }
  }, [el, appearance.theme, appearance.fontSize])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how Reconnect re-attaches; `attach` reads only what is listed, and refs.
  useEffect(() => {
    const host = el.current
    if (!host) return
    let cancelled = false
    let detach: (() => void) | undefined
    // A box hidden behind the chat has no size: attached there, xterm would take the pane to its
    // default 80×24. It attaches once the box is shown.
    let waiting: ResizeObserver | undefined
    const sized = new Promise<void>(resolve => {
      waiting = new ResizeObserver(([entry]) => {
        if ((entry?.contentRect.width ?? 0) > 0) resolve()
      })
      waiting.observe(host)
    })
    void Promise.all([fontReady, sized]).then(() => {
      waiting?.disconnect()
      if (!cancelled) detach = attach(host)
    })
    return () => {
      cancelled = true
      waiting?.disconnect()
      detach?.()
    }
  }, [el, space, mid, paneId, attempt, takesKeys])

  /** Opens an xterm in `host` and attaches it to the pane; returns how to let go of both. */
  function attach(host: HTMLDivElement) {
    const initial = appearanceRef.current
    const initialLook = terminalLook(initial.theme)
    const term = new XTerm({
      fontFamily: FONT,
      fontSize: initial.fontSize,
      cursorBlink: true,
      minimumContrastRatio: initialLook.minimumContrastRatio,
      theme: initialLook.palette,
      linkHandler: writtenLinks(links),
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    fit.fit()
    if (takesKeys) term.focus()
    const linking = term.registerLinkProvider(termLinks(term, links))
    xterm.current = term
    fitAddon.current = fit
    setState({ phase: 'opening' })

    let live: Terminal | null = null
    let gone = false
    const attached = openTerminal(
      space,
      mid,
      paneId,
      { cols: term.cols, rows: term.rows },
      {
        output: (bytes, done) => term.write(bytes, done),
        size: (cols, rows) => setState(s => ({ ...s, size: { cols, rows } })),
        // A stream let go of ends too, later, when the next one is already up.
        end: error => {
          if (!gone) setState(s => ({ ...s, phase: 'ended', error }))
        },
        via: via => {
          if (!gone) setState(s => ({ ...s, via }))
        },
      },
    ).then(
      t => {
        if (!gone) {
          live = t
          liveTerm.current = t
          // Reconcile any font-size change that happened while the stream was opening.
          t.resize(term.cols, term.rows)
          setState(s => ({ ...s, via: t.via, phase: s.phase === 'ended' ? 'ended' : 'open' }))
        }
        return t
      },
      error => {
        if (!gone) setState({ phase: 'ended', error })
        return null
      },
    )

    let heldFor: ReturnType<typeof terminalKey> = 'terminal'
    // Asked at each key down, press and up: one not the terminal's is refused at all three.
    term.attachCustomKeyEventHandler(event => {
      const at = { mac: MAC, agent: agentRef.current, selected: term.hasSelection() }
      // Held, it stays what it was: a Ctrl+C that copied would else interrupt, with nothing selected now.
      const whose = event.repeat ? heldFor : terminalKey(event, at)
      if (event.type === 'keydown') heldFor = whose
      if (whose === 'newline' && event.type === 'keydown') {
        event.preventDefault()
        term.input(NEW_LINE)
      }
      return whose === 'terminal'
    })
    // Once copied, let go of what was selected, for the next Ctrl+C to interrupt.
    const copied = () => {
      if (!MAC) term.clearSelection()
    }
    host.addEventListener('copy', copied)
    const typed = term.onData(s => live?.input(utf8.encode(s)))
    const binary = term.onBinary(s => live?.input(Uint8Array.from(s, c => c.charCodeAt(0))))
    // Clicks and the wheel go to herdr, which knows what the program in the pane takes. A gateway
    // that does not take them leaves the wheel to the page, and a click to xterm, as before. The
    // cells are laid in xterm's screen, which leaves room for a scrollbar beside it in the box.
    const cells = () => (term.element?.querySelector('.xterm-screen') ?? host).getBoundingClientRect()
    const cell = (point: { x: number; y: number }) => cellAt(point, cells(), term)
    let turned = 0
    const turn = (
      wheel: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
      point: { x: number; y: number },
      keys = 0,
    ) => {
      const { notches, left } = turnWheel(turned, wheel, cells().height / term.rows, term.rows)
      turned = left
      if (!notches) return
      const direction = notches < 0 ? 'up' : 'down'
      live?.pointer?.({
        type: 'scroll',
        direction,
        lines: Math.abs(notches),
        ...cell(point),
        modifiers: keys,
      })
    }
    term.attachCustomWheelEventHandler(event => {
      // A pinch arrives as a wheel with Ctrl held.
      if (!live?.pointer || event.ctrlKey) return true
      turn(event, { x: event.clientX, y: event.clientY }, modifiersOf(event))
      return false
    })
    // A finger drawn down turns the wheel up, as far as it went, as it moves a page. xterm follows the
    // finger too, with no history of its own to scroll, and so tells a drag from a tap.
    const unfollow = followFinger(host, (up, point) => {
      if (live?.pointer) turn({ deltaY: up, deltaMode: WheelEvent.DOM_DELTA_PIXEL }, point)
      return !!live?.pointer
    })
    // xterm still selects, and opens a link; a press let go where it began is a click as well. A tap
    // on a phone arrives as one too.
    let pressed: Position | undefined
    const press = (event: MouseEvent) => {
      const point = { x: event.clientX, y: event.clientY }
      pressed = event.button === 0 && within(point, cells()) ? cell(point) : undefined
    }
    const release = (event: MouseEvent) => {
      const down = pressed
      pressed = undefined
      const send = live?.pointer
      if (!down || !send || event.button !== 0) return
      const up = cell({ x: event.clientX, y: event.clientY })
      if (!isClick(down, up, term.hasSelection(), event.metaKey || event.ctrlKey)) return
      const modifiers = modifiersOf(event)
      send({ type: 'mouse', action: 'down', ...up, modifiers })
      send({ type: 'mouse', action: 'up', ...up, modifiers })
    }
    host.addEventListener('mousedown', press, true)
    // xterm takes the release on the page, so as not to lose one let go outside.
    window.addEventListener('mouseup', release, true)
    let settle: ReturnType<typeof setTimeout> | undefined
    // Shown again after hiding behind the chat, it takes the keys, as it does on opening.
    let shown = true
    const observer = new ResizeObserver(([entry]) => {
      const now = (entry?.contentRect.width ?? 0) > 0
      if (now && !shown && takesKeys) term.focus()
      shown = now
      clearTimeout(settle)
      // Hidden behind the chat it has no size: the pane keeps the one it has, for the agent in it and
      // anyone else watching it.
      if (!now) return
      settle = setTimeout(() => {
        fit.fit()
        live?.resize(term.cols, term.rows)
      }, RESIZE_SETTLE_MS)
    })
    observer.observe(host)

    return () => {
      gone = true
      clearTimeout(settle)
      observer.disconnect()
      unfollow()
      host.removeEventListener('copy', copied)
      host.removeEventListener('mousedown', press, true)
      window.removeEventListener('mouseup', release, true)
      typed.dispose()
      binary.dispose()
      linking.dispose()
      void attached.then(t => t?.close())
      fitAddon.current = null
      liveTerm.current = null
      xterm.current = null
      term.dispose()
    }
  }

  return {
    state,
    reconnect: useCallback(() => {
      setState({ phase: 'opening' })
      setAttempt(n => n + 1)
    }, []),
    /** A key from a key bar, typed into the terminal as if on a keyboard. */
    press: (key: BarKey) => {
      const term = xterm.current
      term?.input(barKeyBytes(key, term.modes.applicationCursorKeysMode), true)
    },
    /** Brings up the system keyboard, or puts it away; within a tap, so iOS allows it. */
    toggleKeyboard: () => {
      const term = xterm.current
      if (term?.textarea && document.activeElement === term.textarea) term.blur()
      else term?.focus()
    },
    /** Pastes `text` at the cursor, as the user's own paste would, and takes the keys. */
    paste: (text: string) => {
      xterm.current?.paste(text)
      xterm.current?.focus()
    },
  }
}
