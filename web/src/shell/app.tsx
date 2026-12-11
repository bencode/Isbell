import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '../components/button'
import { ErrorBoundary } from '../components/error-boundary'
import { useI18n } from '../core/i18n'
import { updateLocal, useLocal } from '../core/prefs'
import { usePushSync } from '../core/push'
import { SpaceProvider, useProjects, useSpaceView } from '../core/space'
import { Join, takeKeyFromLink } from '../features/join/join-page'
import { useNameRequests } from '../features/session/name-requests'
import { PHONE } from '../utils/phone'
import { Loading } from './loading'
import { useNotifications } from './notify'

if (PHONE) {
  // Lets the phone's styles in styles.css apply.
  document.documentElement.dataset.shell = 'phone'
  // iOS shows :active only when the page listens for touches.
  document.addEventListener('touchstart', () => {}, { passive: true })
  // The page scrolls, and the home page puts itself back where it was (mobile/home.tsx).
  history.scrollRestoration = 'manual'
}

// Each shell is loaded only where it is used, and so is the page that tells a newcomer what Isbell is.
const Shell = lazy(() =>
  PHONE
    ? import('./mobile/routes').then(m => ({ default: m.MobileRoutes }))
    : import('./workbench/routes').then(m => ({ default: m.WorkbenchRoutes })),
)
const Landing = lazy(() => import('./landing/landing').then(m => ({ default: m.Landing })))

/** Opened from the Home Screen: someone who installed Isbell knows what it is. */
const INSTALLED = matchMedia('(display-mode: standalone)').matches

export function App() {
  const { key } = useLocal()
  // A key from a link is offered on the join page rather than trusted silently.
  const [linked, setLinked] = useState(takeKeyFromLink)
  const [rejected, setRejected] = useState(false)
  // Without a key in hand, the page about Isbell, with a place for the key at its end.
  if (!key && !linked && !rejected && !INSTALLED)
    return (
      <Suspense fallback={<Loading />}>
        <Landing />
      </Suspense>
    )
  if (!key || linked)
    return (
      <Join
        rejected={rejected}
        initial={linked}
        onJoined={() => {
          setLinked(null)
          setRejected(false)
        }}
      />
    )
  return (
    <SpaceProvider spaceKey={key}>
      <Connected
        onRejected={() => {
          setRejected(true)
          updateLocal(() => ({ key: null }))
        }}
      />
    </SpaceProvider>
  )
}

function Connected({ onRejected }: { onRejected: () => void }) {
  const view = useSpaceView()
  const projects = useProjects()
  useNotifications(projects, view.loaded)
  useNameRequests(projects)
  usePushSync()
  const rejected = view.status === 'rejected'
  useEffect(() => {
    if (rejected) onRejected()
  }, [rejected, onRejected])
  if (rejected) return null
  return (
    <ErrorBoundary fallback={<Broken />}>
      <Suspense fallback={<Loading />}>
        <Shell />
      </Suspense>
    </ErrorBoundary>
  )
}

/** In place of a page that failed, such as one whose code is gone after an update: only a reload
 * loads it again, so that is what it offers. */
function Broken() {
  const t = useI18n()
  return (
    <div className="m-6 flex flex-col items-start gap-3">
      <p className="m-0 text-muted">{t('app.broken')}</p>
      <Button onClick={() => location.reload()}>{t('app.reload')}</Button>
    </div>
  )
}
