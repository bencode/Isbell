// What a newcomer sees at isbell.fmap.cn without a key, on one screen: what Isbell is, how to set it
// up, and the place for the key, where joining opens the app. At /about, apart from the app, it is the
// page to send anyone, those already in a space too.

import '@fontsource-variable/instrument-sans/wdth.css'
import { Button, buttonClass } from '../../components/button'
import { Command } from '../../components/command'
import { uiLabels, useI18n } from '../../core/i18n'
import { applyTheme, type Prefs, updateLocal, useLocal, useSystemDark } from '../../core/prefs'
import { useJoin } from '../../features/join/join-page'
import styles from './landing.module.scss'

const REPO = 'https://github.com/bencode/Isbell'
const DOCS = `${REPO}/blob/main/docs`
/** docs/setup.md, as the site serves it (deploy/web.Dockerfile): the agent reads it and follows it. */
const SETUP = 'https://isbell.fmap.cn/setup.md'

/** A site served from mainland China shows its filing number, linked to the registry. */
const ICP = import.meta.env.VITE_ICP_NUMBER

const setPrefs = (patch: Partial<Prefs>) => updateLocal(l => ({ prefs: { ...l.prefs, ...patch } }))

/** The key, on one line; what is wrong with it goes under. */
function KeyLine({ onJoined }: { onJoined: () => void }) {
  const t = useI18n()
  const { key, setKey, problem, join } = useJoin({ onJoined })
  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        join()
      }}
    >
      <div className={styles.key}>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          value={key}
          onChange={e => setKey(e.target.value)}
          placeholder="isbk1-…"
          spellCheck={false}
          aria-label={t('join.key')}
          aria-invalid={problem !== null}
          aria-describedby={problem ? 'key-problem' : undefined}
        />
        <Button type="submit" size="small" disabled={!key.trim()}>
          {t('landing.enter')}
        </Button>
      </div>
      {problem ? (
        <p id="key-problem" role="alert" className={styles.problem}>
          {t(problem)}
        </p>
      ) : null}
    </form>
  )
}

/** `about`: opened at its own link rather than in place of the app, where joining then goes. */
export function Landing({ about = false }: { about?: boolean }) {
  const t = useI18n()
  const { key, prefs } = useLocal()
  const systemDark = useSystemDark()
  const dark = prefs.theme === 'system' ? systemDark : prefs.theme === 'dark'
  // Someone already in a space, who has nothing to join.
  const member = about && key !== null
  const shade = dark ? 'dark' : 'light'
  const labels = uiLabels(t)
  const [before, after] = t('landing.then').split('{herdr}')
  return (
    <div className={styles.page} lang={t.locale}>
      <div className={styles.wrap}>
        <nav className={styles.nav}>
          <span className={styles.brand}>
            <img src="/icons/icon.svg" alt="" width={24} height={24} />
            Isbell
          </span>
          <a href={REPO}>GitHub</a>
          <button
            type="button"
            onClick={() => {
              const theme = dark ? 'light' : 'dark'
              applyTheme(theme)
              setPrefs({ theme })
            }}
          >
            {t('landing.theme')}
          </button>
          <button type="button" onClick={() => setPrefs({ lang: t.locale === 'en' ? 'zh' : 'en' })}>
            {t('landing.otherLang')}
          </button>
        </nav>

        <main className={styles.main}>
          <section className={styles.what}>
            <div>
              <h1>{t('landing.title')}</h1>
              <p className={styles.lede}>{t('landing.lede')}</p>
              <p className={styles.works}>{t('landing.works')}</p>
            </div>
            <picture>
              <source media="(max-width: 860px)" srcSet={`/landing/agents-phone-${shade}.webp`} />
              <img className={styles.shot} src={`/landing/agents-${shade}.webp`} alt={t('landing.alt')} />
            </picture>
          </section>

          <section>
            <h2>{t('landing.setup')}</h2>
            <ol className={styles.steps}>
              <li>
                <h3>{t('landing.agent')}</h3>
                <p>{t('landing.agentText')}</p>
                <Command text={t('landing.say', { url: SETUP })} labels={labels} primary />
              </li>
              <li>
                <h3>{t('landing.key')}</h3>
                <p>{t('landing.keyText')}</p>
                <Command text="isbell space show" labels={labels} />
              </li>
              {member ? (
                <li>
                  <h3>{t('landing.open')}</h3>
                  <p>{t('landing.openText')}</p>
                  <a className={`${styles.open} ${buttonClass('primary')}`} href="/">
                    {t('landing.open')}
                  </a>
                </li>
              ) : (
                <li>
                  <h3>{t('landing.paste')}</h3>
                  <p>{t('landing.pasteText')}</p>
                  <KeyLine
                    onJoined={() => {
                      if (about) location.assign('/')
                    }}
                  />
                </li>
              )}
            </ol>
            <p className={styles.then}>
              {before}
              <code>herdr</code>
              {after}
            </p>
          </section>
        </main>

        <footer className={styles.footer}>
          <span>{t('landing.privacy')}</span>
          <a href={`${DOCS}/how-it-works.md`}>{t('landing.how')}</a>
          <a href={`${DOCS}/install.md`}>{t('landing.byHand')}</a>
          <a href={`${DOCS}/self-hosting.md`}>{t('landing.self')}</a>
          {ICP ? <a href="https://beian.miit.gov.cn/">{ICP}</a> : null}
        </footer>
      </div>
    </div>
  )
}
