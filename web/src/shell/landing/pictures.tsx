// The landing page's pictures: windows and phones of Isbell itself, taken from its own screens with
// made-up work in them (public/landing), in the reader's language and theme, set out by pictures.module.scss.

import type { ReactNode } from 'react'
import { useI18n } from '../../core/i18n'
import { useLocal, useSystemDark } from '../../core/prefs'
import styles from './pictures.module.scss'

/** Each picture's own size, which keeps its room while it loads. */
const SIZES = {
  hero: [2640, 1368],
  team: [2320, 1016],
  many: [640, 924],
  rail: [390, 700],
  read: [1240, 1145],
  code: [932, 460],
  image: [992, 540],
  term: [880, 860],
  claude: [572, 522],
  codex: [572, 522],
  pi: [572, 522],
  agy: [572, 522],
  'claude-slim': [606, 921],
  'codex-slim': [606, 921],
  'pi-slim': [606, 921],
  'agy-slim': [606, 921],
  'phone-ask': [930, 1581],
  'phone-question': [810, 1328],
  'phone-answered': [600, 983],
  'phone-term': [780, 1064],
  'phone-web': [780, 1462],
} as const

type Shot = keyof typeof SIZES

/** Pictures with no words of Isbell's in them, the same in both languages. */
const WORDLESS: readonly Shot[] = ['code', 'rail']

const AGENTS = ['claude', 'codex', 'pi', 'agy'] as const

export function useDark(): boolean {
  const { theme } = useLocal().prefs
  const systemDark = useSystemDark()
  return theme === 'system' ? systemDark : theme === 'dark'
}

function Picture({ of, alt = '', className }: { of: Shot; alt?: string; className?: string | undefined }) {
  const { locale } = useI18n()
  const shade = useDark() ? 'dark' : 'light'
  const [width, height] = SIZES[of]
  const name = WORDLESS.includes(of) ? of : `${of}-${locale === 'en' ? 'en' : 'zh'}`
  return (
    <img
      className={className}
      src={`/landing/${name}-${shade}.webp`}
      width={width}
      height={height}
      alt={alt}
      loading="lazy"
    />
  )
}

const Window = ({ at, children }: { at?: string | undefined; children: ReactNode }) => (
  <div className={`${styles.window} ${at ?? ''}`}>{children}</div>
)

/** A phone, with the bar iOS draws over the app. */
const Phone = ({ at, children }: { at?: string | undefined; children: ReactNode }) => (
  <div className={`${styles.phone} ${at ?? ''}`}>
    <div className={styles.bar} aria-hidden="true">
      9:41
      <svg viewBox="0 0 44 12" fill="currentColor" aria-hidden="true">
        <rect y="7" width="3" height="5" rx="1" />
        <rect x="5" y="5" width="3" height="7" rx="1" />
        <rect x="10" y="2.5" width="3" height="9.5" rx="1" />
        <rect x="15" width="3" height="12" rx="1" />
        <rect
          x="23.5"
          y="0.5"
          width="17"
          height="11"
          rx="3"
          fill="none"
          stroke="currentColor"
          opacity="0.45"
        />
        <rect x="25" y="2" width="14" height="8" rx="1.7" />
        <rect x="41.8" y="4" width="1.4" height="4" rx="0.7" opacity="0.5" />
      </svg>
    </div>
    {children}
  </div>
)

/** The whole workbench, and the same question on a phone. */
export function Hero() {
  const t = useI18n()
  return (
    <div className={styles.hero}>
      <div className={styles.stage}>
        <Window>
          <Picture of="hero" alt={t('landing.alt')} />
        </Window>
        <Phone>
          <Picture of="phone-ask" alt={t('landing.altPhone')} />
        </Phone>
      </div>
    </div>
  )
}

/** On a phone, the team's agents and their tasks, one under the other. */
const Team = () => (
  <>
    <Window at={styles.teamAgents}>
      <Picture of="team" />
    </Window>
    <Window at={styles.teamTasks}>
      <Picture of="team" />
    </Window>
  </>
)

const Reading = () => (
  <>
    <Window at={styles.doc}>
      <Picture of="read" />
    </Window>
    <Window at={styles.code}>
      <Picture of="code" />
    </Window>
    <Window at={styles.image}>
      <Picture of="image" />
    </Window>
    <Phone>
      <Picture of="phone-web" />
    </Phone>
  </>
)

/** One terminal on both, joined directly, or through the server when that fails. */
function Direct() {
  const t = useI18n()
  return (
    <>
      <Window>
        <Picture of="term" />
      </Window>
      <Phone>
        <Picture of="phone-term" />
      </Phone>
      <svg className={styles.link} viewBox="0 0 624 110" fill="none" aria-hidden="true">
        <path className={styles.relayLine} d="M150 0V82H520V0" />
        <path className={styles.straightLine} d="M180 4V42H490V4" />
      </svg>
      <span className={styles.straight}>{t('landing.straight')}</span>
      <span className={styles.relay}>{t('landing.relay')}</span>
    </>
  )
}

const Machines = () => (
  <>
    <Window at={styles.rail}>
      <Picture of="rail" />
    </Window>
    <Window at={styles.list}>
      <Picture of="many" />
    </Window>
  </>
)

/** Each at its own work, told apart by its maker's logo (from @lobehub/icons-static-svg, MIT). */
const Agents = () =>
  AGENTS.map(agent => (
    <Window key={agent}>
      <span className={styles.logo}>
        <img src={`/landing/logos/${agent}.svg`} alt="" />
      </span>
      <Picture of={agent} className={styles.wide} />
      <Picture of={`${agent}-slim`} className={styles.slim} />
    </Window>
  ))

/** The push over the question, and what follows the answer. */
function OnPhone() {
  const t = useI18n()
  return (
    <>
      <Phone at={styles.question}>
        <Picture of="phone-question" />
      </Phone>
      <Phone at={styles.answered}>
        <Picture of="phone-answered" />
      </Phone>
      <div className={styles.push}>
        <img src="/icons/icon.svg" alt="" />
        <div>
          <b>{t('notify.blocked', { name: 'Euler' })}</b>
          {t('landing.push')}
        </div>
        <time>{t('landing.pushTime')}</time>
      </div>
    </>
  )
}

const PLATES = {
  team: Team,
  reading: Reading,
  direct: Direct,
  machines: Machines,
  agents: Agents,
  onPhone: OnPhone,
}

/** What Isbell does, in the page's order; the first two take a row each. */
export const FEATURES = ['team', 'reading', 'direct', 'machines', 'agents', 'onPhone'] as const

export type Feature = (typeof FEATURES)[number]

/** A feature's picture. It only shows what the words under it say, so a screen reader skips it. */
export function Plate({ of }: { of: Feature }) {
  const Content = PLATES[of]
  return (
    <div className={styles.frame} aria-hidden="true">
      <div className={`${styles.stage} ${styles.plate} ${styles[of]}`}>
        <Content />
      </div>
    </div>
  )
}
