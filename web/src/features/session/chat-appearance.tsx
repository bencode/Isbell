// The chat's Aa: its text size and how wide its column runs, kept for every session.

import {
  AppearancePopover,
  Setting,
  TextSizeSetting,
} from '../../components/renderers/markdown/appearance-control'
import { Segmented } from '../../components/segmented'
import { useI18n } from '../../core/i18n'
import { setChat, useLocal } from '../../core/prefs'
import { CHAT_FONT_SIZE } from '../../model/chat/appearance'

export function ChatAppearanceControl() {
  const t = useI18n()
  const { fontSize, width } = useLocal().chat
  return (
    <AppearancePopover label={t('chat.appearance')}>
      <TextSizeSetting
        value={fontSize}
        min={CHAT_FONT_SIZE.min}
        max={CHAT_FONT_SIZE.max}
        label={t('files.textSize')}
        onChange={size => setChat({ fontSize: size })}
      />
      <Setting legend={t('chat.width')}>
        <Segmented
          label={t('chat.width')}
          value={width}
          onChange={next => setChat({ width: next })}
          segments={[
            { value: 'standard', label: t('chat.widthStandard') },
            { value: 'wide', label: t('chat.widthWide') },
            { value: 'full', label: t('chat.widthFull') },
          ]}
        />
      </Setting>
    </AppearancePopover>
  )
}
