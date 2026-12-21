// What a newcomer sees at isbell.fmap.dev without a key: what Isbell does, how it keeps to their
// machines, how to set it up, and a place for the key at the end. Joining there opens the app.
// At /about, apart from the app, it is the page to send anyone, those already in a space too.

import '@fontsource-variable/instrument-sans/wdth.css'
import type { ReactNode } from 'react'
import { Command } from '../../components/command'
import { type Key, uiLabels, useI18n } from '../../core/i18n'
import { useLocal } from '../../core/prefs'
import { JoinForm } from '../../features/join/join-page'
import { FileFrame, PrivacyWire, TeamFrame } from './frames'
import styles from './landing.module.scss'
import { Switchboard } from './switchboard'

const REPO = 'https://github.com/bencode/Isbell'
const DOCS = `${REPO}/blob/main/docs`
const SETUP =
  'Set up Isbell on this machine: read https://raw.githubusercontent.com/bencode/Isbell/main/docs/setup.md and follow it.'

/** A site served from mainland China shows its filing number, linked to the registry. */
const ICP = import.meta.env.VITE_ICP_NUMBER

/** The page's copy marks its emphasis with *stars*; each starred part comes out as `mark`. */
const rich = (text: string, mark: (part: string, key: number) => ReactNode) =>
  text.split('*').map((part, i) => (i % 2 ? mark(part, i) : part))

const bold = (text: string) => rich(text, (part, key) => <b key={key}>{part}</b>)

function Logo() {
  return <img className={styles.logo} src="/icons/icon.svg" alt="" width={24} height={24} />
}

function Points({ items }: { items: readonly [Key, 'ask' | 'run' | 'idle'][] }) {
  const t = useI18n()
  return (
    <ul className={styles.points}>
      {items.map(([key, look]) => (
        <li key={key} className={styles[look]}>
          {bold(t(key))}
        </li>
      ))}
    </ul>
  )
}

function Shot({ name, alt, width, height }: { name: string; alt: string; width: number; height: number }) {
  return (
    <picture>
      <source media="(prefers-color-scheme: dark)" srcSet={`/landing/${name}-dark.png`} />
      <img
        className={styles.shot}
        src={`/landing/${name}.png`}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
      />
    </picture>
  )
}

function Head({ eyebrow, title, lede }: { eyebrow: Key; title: Key; lede: Key }) {
  const t = useI18n()
  return (
    <>
      <p className={styles.eyebrow}>{t(eyebrow)}</p>
      <h2 className={styles.display}>{t(title)}</h2>
      <p className={styles.lede}>{t(lede)}</p>
    </>
  )
}

/** `about`: opened at its own link rather than in place of the app, where joining then goes. */
export function Landing({ about = false }: { about?: boolean }) {
  const t = useI18n()
  const { key } = useLocal()
  // Someone already in a space, who has nothing to join.
  const member = about && key !== null
  return (
    <div className={styles.page}>
      <nav className={styles.nav}>
        <div className={styles.wrap}>
          <a className={styles.brand} href="#top">
            <Logo />
            Isbell
          </a>
          <div className={styles.links}>
            <a href="#features">{t('landing.nav.features')}</a>
            <a href="#privacy">{t('landing.nav.privacy')}</a>
            <a href="#start">{t('landing.nav.start')}</a>
            <a href={REPO}>GitHub</a>
          </div>
          {member ? (
            <a className={styles.btn} href="/">
              {t('landing.nav.open')}
            </a>
          ) : (
            <a className={styles.btn} href="#join">
              {t('landing.nav.join')}
            </a>
          )}
        </div>
      </nav>

      <header className={styles.hero} id="top">
        <div className={styles.wrap}>
          <div>
            <h1 className={styles.display}>
              {rich(t('landing.hero.title'), (part, key) => (
                <em key={key}>{part}</em>
              ))}
            </h1>
            <p className={styles.lede}>{t('landing.hero.lede')}</p>
            <div className={styles.cta}>
              <a className={`${styles.btn} ${styles.primary}`} href="#start">
                {t('landing.hero.setup')}
              </a>
              <a className={styles.btn} href={REPO}>
                {t('landing.hero.github')}
              </a>
            </div>
            <p className={styles.works}>{t('landing.hero.works')}</p>
          </div>
          <Switchboard />
        </div>
      </header>

      <main>
        <section className={styles.feature} id="features">
          <div className={styles.wrap}>
            <Head
              eyebrow="landing.browser.eyebrow"
              title="landing.browser.title"
              lede="landing.browser.lede"
            />
            <Points
              items={[
                ['landing.browser.asking', 'ask'],
                ['landing.browser.chat', 'run'],
                ['landing.browser.find', 'idle'],
              ]}
            />
            <div className={styles.bleed}>
              <Shot name="workbench" alt={t('landing.browser.alt')} width={3616} height={1840} />
            </div>
          </div>
        </section>

        <section className={styles.feature}>
          <div className={styles.wrap}>
            <Head eyebrow="landing.phone.eyebrow" title="landing.phone.title" lede="landing.phone.lede" />
            <Points
              items={[
                ['landing.phone.push', 'ask'],
                ['landing.phone.chat', 'run'],
                ['landing.phone.rest', 'idle'],
              ]}
            />
            <div className={styles.phones}>
              <Shot name="phone" alt={t('landing.phone.alt')} width={2088} height={1480} />
            </div>
            <p className={styles.note}>{t('landing.phone.soon')}</p>
          </div>
        </section>

        <section className={styles.feature}>
          <div className={`${styles.wrap} ${styles.split}`}>
            <div>
              <Head eyebrow="landing.files.eyebrow" title="landing.files.title" lede="landing.files.lede" />
              <Points
                items={[
                  ['landing.files.share', 'run'],
                  ['landing.files.apart', 'idle'],
                ]}
              />
            </div>
            <FileFrame />
          </div>
        </section>

        <section className={styles.feature}>
          <div className={styles.wrap}>
            <Head eyebrow="landing.team.eyebrow" title="landing.team.title" lede="landing.team.lede" />
            <TeamFrame />
          </div>
        </section>

        <section className={styles.feature} id="privacy">
          <div className={styles.wrap}>
            <Head
              eyebrow="landing.privacy.eyebrow"
              title="landing.privacy.title"
              lede="landing.privacy.lede"
            />
            <PrivacyWire />
            <div className={styles.facts}>
              <div>
                <h4>{t('landing.privacy.directFirst')}</h4>
                <p>{t('landing.privacy.directFirstText')}</p>
              </div>
              <div>
                <h4>{t('landing.privacy.key')}</h4>
                <p>{t('landing.privacy.keyText')}</p>
              </div>
              <div>
                <h4>{t('landing.privacy.tls')}</h4>
                <p>{t('landing.privacy.tlsText')}</p>
              </div>
              <div>
                <h4>{t('landing.privacy.own')}</h4>
                <p>
                  {rich(t('landing.privacy.ownText'), (part, key) => (
                    <a key={key} className={styles.inline} href={`${DOCS}/self-hosting.md`}>
                      {part}
                    </a>
                  ))}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.feature} id="start">
          <div className={styles.wrap}>
            <p className={styles.eyebrow}>{t('landing.start.eyebrow')}</p>
            <h2 className={styles.display}>{t('landing.start.title')}</h2>
            <ol className={styles.steps}>
              <li>
                <h4>{t('landing.start.agent')}</h4>
                <p>{t('landing.start.agentText')}</p>
                <div className={styles.paste}>
                  <Command text={SETUP} labels={uiLabels(t)} />
                </div>
              </li>
              <li>
                <h4>{t('landing.start.key')}</h4>
                <p>{t('landing.start.keyText')}</p>
              </li>
              <li>
                <h4>{t('landing.start.paste')}</h4>
                <p>{t('landing.start.pasteText')}</p>
              </li>
            </ol>
            <p className={styles.need}>
              {rich(t('landing.start.systems'), (part, key) => (
                <a key={key} className={styles.inline} href={`${DOCS}/install.md#from-source`}>
                  {part}
                </a>
              ))}
            </p>
          </div>
        </section>

        {member ? null : (
          <section className={styles.join} id="join">
            <div className={styles.wrap}>
              <div className={styles.joinbox}>
                <div>
                  <h2 className={styles.display}>{t('join.title')}</h2>
                  <p>{t('join.body')}</p>
                </div>
                <JoinForm
                  onJoined={() => {
                    if (about) location.assign('/')
                  }}
                />
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <a className={styles.brand} href="#top">
            <Logo />
            Isbell
          </a>
          <a href={REPO}>GitHub</a>
          <a href={`${DOCS}/how-it-works.md`}>{t('landing.foot.how')}</a>
          <a href={`${DOCS}/self-hosting.md`}>{t('landing.foot.self')}</a>
          <a href={`${REPO}/blob/main/LICENSE`}>MIT</a>
          <span className={styles.status}>{t('landing.foot.status')}</span>
          {ICP ? (
            <a className={styles.filing} href="https://beian.miit.gov.cn/">
              {ICP}
            </a>
          ) : null}
        </div>
      </footer>
    </div>
  )
}
