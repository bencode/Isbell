// The preview origin's worker: every request a page makes under /p/<token>/ is answered with the
// file at that path under its project's root, as the bridge that opened it reads it from the app.
// The bytes go back as they are; only the headers are added. A request with a Range, as a player's,
// is answered with the part the app read (206), or, from an app too old for parts, the whole (200).

// What a page may reach: its own files, and https resources such as libraries, fonts and images
// from a CDN. fetch and its kin reach only its own files.
const POLICY = [
  "default-src 'self' https: data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https: blob:",
  "style-src 'self' 'unsafe-inline' https:",
  "connect-src 'self'",
  "form-action 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  const [, prefix, token, ...rest] = url.pathname.split('/')
  if (url.origin !== location.origin || prefix !== 'p' || !token) return
  const range = rangeOf(e.request.headers.get('range'))
  e.respondWith(answer(token, rest.map(decodeURIComponent).join('/'), range))
})

/** The one range a `Range: bytes=…` asks for, as {start, end?} or {suffix}; undefined for none, or
 * for several or a malformed one, which are answered whole. */
function rangeOf(header) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!m || (m[1] === '' && m[2] === '')) return undefined
  if (m[1] === '') return { suffix: Number(m[2]) }
  if (m[2] === '') return { start: Number(m[1]) }
  const [start, end] = [Number(m[1]), Number(m[2])]
  // One that ends before it starts is to be ignored.
  return end < start ? undefined : { start, end }
}

async function answer(token, rel, range) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const bridge = windows.find(w => {
    const at = new URL(w.url)
    return at.pathname === '/host.html' && at.searchParams.get('t') === token
  })
  if (!bridge) return new Response('This preview has closed.', { status: 503 })
  const { port1, port2 } = new MessageChannel()
  const file = new Promise(resolve => {
    port1.onmessage = e => resolve(e.data)
  })
  bridge.postMessage({ rel, ...(range ? { range } : {}) }, [port2])
  const { status, type, bytes, start, total } = await file
  const headers = {
    'content-security-policy': POLICY,
    ...(type ? { 'content-type': type } : {}),
    // Only a part says ranges are taken: an app too old for them answers each with the whole file.
    ...(status === 206
      ? {
          'accept-ranges': 'bytes',
          'content-range': `bytes ${start}-${start + bytes.byteLength - 1}/${total}`,
          'content-length': String(bytes.byteLength),
        }
      : {}),
  }
  return new Response(bytes ?? null, { status, headers })
}
