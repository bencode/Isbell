import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { dropOldDrafts } from './core/drafts'
import { I18nProvider } from './core/i18n'
import { registerWorker } from './core/push'
import { reloadWhenChunksAreGone } from './core/stale-page'
import { messages } from './locales'
import { AGENTS_PATH } from './model/agent-share'
import { SHARE_PATH } from './model/share'
import { App } from './shell/app'
import '@fontsource-variable/instrument-sans'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './styles.css'

// A share's link, of a file or of agents, stands apart from the app, for someone who has no space
// here; so does the page about Isbell at a link of its own, for someone who has a space here as much
// as for someone who has none.
const ABOUT_PATH = '/about'
const { pathname } = window.location
const SharePage = lazy(() => import('./shell/share/share-page').then(m => ({ default: m.SharePage })))
const AgentsPage = lazy(() => import('./shell/share/agents-page').then(m => ({ default: m.AgentsPage })))
const Landing = lazy(() => import('./shell/landing/landing').then(m => ({ default: m.Landing })))
const apart =
  pathname === SHARE_PATH ? (
    <SharePage />
  ) : pathname === AGENTS_PATH ? (
    <AgentsPage />
  ) : pathname === ABOUT_PATH ? (
    <Landing about />
  ) : null

if (!apart) registerWorker()
dropOldDrafts()
reloadWhenChunksAreGone()

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')
createRoot(root).render(
  <StrictMode>
    <I18nProvider messages={messages}>
      <BrowserRouter>{apart ? <Suspense>{apart}</Suspense> : <App />}</BrowserRouter>
    </I18nProvider>
  </StrictMode>,
)
