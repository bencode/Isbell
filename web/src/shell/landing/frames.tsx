// Parts of the app drawn for the landing page, with made-up projects and agents in English, as in
// the screenshots; and the picture of who talks to whom, in the page's language.

import type { ReactNode } from 'react'
import { useI18n } from '../../core/i18n'
import styles from './landing.module.scss'

/** A Markdown file being read, with the box that shares it by link. */
export function FileFrame() {
  return (
    <div className={`${styles.frame} ${styles.fileFrame}`} aria-hidden="true">
      <div className={styles.fbar}>
        <span>atlas-web / docs / checkout.md</span>
        <span className={styles.sharing}>Sharing</span>
      </div>
      <div className={styles.fbody}>
        <h3>Checkout, after expired cards</h3>
        <p>
          A card is checked before it is charged. An expired one stops the order with a message the shopper
          can act on.
        </p>
        <div className={styles.flow}>
          <span>Cart</span>
          <i />
          <span className={styles.hl}>Check card</span>
          <i />
          <span>Charge</span>
          <i />
          <span>Receipt</span>
        </div>
        <pre>
          <span className={styles.k}>if</span> (card.expires &lt; today) {'{\n  '}
          <span className={styles.k}>return</span> stop(<span className={styles.s}>'card_expired'</span>)
          {'\n}'}
        </pre>
      </div>
      <div className={styles.sharepop}>
        <div className={styles.shareLink}>
          <span>isbell.fmap.dev/share#isbk1-…/docs/checkout.md</span>
          <b>Copy</b>
        </div>
        <div className={styles.lasts}>
          <span>1 hour</span>
          <span className={styles.on}>1 day</span>
          <span>7 days</span>
        </div>
        <div className={styles.left}>23h 41m left · Stop sharing</div>
      </div>
    </div>
  )
}

function Card({ title, sum, children }: { title: string; sum: string; children: ReactNode }) {
  return (
    <div className={styles.tcard}>
      <header>
        {title}
        <small>{sum}</small>
      </header>
      <div className={styles.tbody}>{children}</div>
    </div>
  )
}

function Role({ hue, name, what, under }: { hue: number; name: string; what: string; under?: boolean }) {
  return (
    <div className={`${styles.role} ${under ? styles.under : ''}`}>
      <span className={styles.av} style={{ background: `var(--hue-${hue})`, color: `var(--hue-${hue}-ink)` }}>
        {name[0]}
      </span>
      {name}
      <span className={styles.what}>{what}</span>
    </div>
  )
}

function Task({ title, who }: { title: string; who: string }) {
  return (
    <div className={styles.task}>
      <span className={`${styles.dot} ${styles.run}`} />
      {title}
      <small>{who}</small>
    </div>
  )
}

/** The team: roles under a lead, the tasks under way, and the messages left for you. */
export function TeamFrame() {
  return (
    <div className={styles.team} aria-hidden="true">
      <Card title="Agents" sum="roles">
        <Role hue={0} name="Euler" what="leads" />
        <Role hue={1} name="Noether" what="migrations" under />
        <Role hue={2} name="Ada" what="docs" under />
        <Role hue={3} name="Gauss" what="importer" />
      </Card>
      <Card title="Now" sum="3 doing · 4 to do">
        <Task title="Handle expired cards" who="Euler · Ship checkout 2.4" />
        <Task title="Move orders to the new schema" who="Noether · Ship checkout 2.4" />
        <Task title="Import 40k rows under a minute" who="Gauss · Faster onboarding" />
      </Card>
      <Card title="Messages" sum="1 for you">
        <div className={`${styles.msg} ${styles.ask}`}>
          <span className={styles.mk}>asks</span>
          <b>Open a PR for checkout 2.4?</b>
          <span>Euler: tests pass; I suggest yes.</span>
        </div>
        <div className={styles.msg}>
          <span className={`${styles.mk} ${styles.done}`}>done</span>
          <b>Release notes are ready</b>
          <span>Ada: docs/release-2.4.md</span>
        </div>
      </Card>
    </div>
  )
}

/** The relay above, introducing your browser and your machines, which then talk directly. */
export function PrivacyWire() {
  const t = useI18n()
  return (
    <div className={styles.wire}>
      <div className={`${styles.node} ${styles.relay}`}>
        <span className={styles.tag}>{t('landing.privacy.relayTag')}</span>
        <h4>{t('landing.privacy.relay')}</h4>
        <p>{t('landing.privacy.relayText')}</p>
      </div>
      <svg className={styles.linksSvg} viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden="true">
        <path d="M150 0 C 150 40, 50 30, 50 70" />
        <path d="M150 0 C 150 40, 250 30, 250 70" />
      </svg>
      <div className={`${styles.node} ${styles.browser}`}>
        <span className={styles.tag}>{t('landing.privacy.browserTag')}</span>
        <h4>{t('landing.privacy.browser')}</h4>
        <p>{t('landing.privacy.browserText')}</p>
      </div>
      <div className={styles.direct}>{t('landing.privacy.direct')}</div>
      <div className={`${styles.node} ${styles.machine}`}>
        <span className={styles.tag}>{t('landing.privacy.machineTag')}</span>
        <h4>{t('landing.privacy.machine')}</h4>
        <p>{t('landing.privacy.machineText')}</p>
      </div>
    </div>
  )
}
