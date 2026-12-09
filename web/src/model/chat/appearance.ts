// How the chat reads: its text size and how wide its column runs. Pure, so the settings store can
// use it without bringing in the chat.

export type ChatWidth = 'standard' | 'wide' | 'full'

export type ChatAppearance = {
  /** In px; `CHAT_FONT_SIZE.base`, the page's own, shows the chat as it was made. */
  fontSize: number
  /** 'full' runs as wide as the chat's tab. */
  width: ChatWidth
}

export const CHAT_FONT_SIZE = { min: 12, max: 20, base: 14 }
export const CHAT_WIDTHS: readonly ChatWidth[] = ['standard', 'wide', 'full']

export const DEFAULT_CHAT: ChatAppearance = { fontSize: CHAT_FONT_SIZE.base, width: 'standard' }

/** Saved settings field by field: each one that is not valid takes its default. */
export function chatAppearance(saved: Partial<Record<keyof ChatAppearance, unknown>>): ChatAppearance {
  const size = saved.fontSize
  return {
    fontSize:
      typeof size === 'number' && Number.isFinite(size)
        ? Math.min(CHAT_FONT_SIZE.max, Math.max(CHAT_FONT_SIZE.min, Math.round(size)))
        : DEFAULT_CHAT.fontSize,
    width: CHAT_WIDTHS.find(w => w === saved.width) ?? DEFAULT_CHAT.width,
  }
}
