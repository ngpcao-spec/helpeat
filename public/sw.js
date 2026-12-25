const scope = new URL(self.registration.scope)
const appName = 'Ăn Gì Now'
const cachePrefix = 'helpeat-shell:' + scope.pathname + ':'
const release = 'source'
const assetFiles = ['styles.css', 'app.mjs', 'copy.mjs', 'icons.mjs', 'catalog.mjs', 'time.mjs', 'demo.mjs', 'journal.mjs',
  'outing-wait.mjs', 'assets/helpeat-mascotte.webp', 'hero.webp', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']
const mediaFiles = ['assets/helpeat-mascotte.mp4']
const cacheName = cachePrefix + release
const shellDocument = new URL(release === 'source' ? 'index.html' : 'app-shell-' + release + '.html', scope).href
const shell = new Set([shellDocument, ...assetFiles.map(file => new URL(file, scope).href)])
const assetPath = new URL('assets/', scope).pathname
const media = new Set(mediaFiles.map(file => new URL(file, scope).href))
const mediaDownloads = new Map()

async function cachedMedia(url) {
  if (!mediaDownloads.has(url)) {
    const download = (async () => {
      const cache = await caches.open(cacheName).catch(() => null)
      const saved = await cache?.match(url).catch(() => null)
      if (saved) return saved
      const response = await fetch(url)
      if (response.status === 200) await cache?.put(url, response.clone()).catch(() => {})
      return response
    })().finally(() => mediaDownloads.delete(url))
    mediaDownloads.set(url, download)
  }
  return (await mediaDownloads.get(url)).clone()
}

async function mediaResponse(request) {
  const header = request.headers.get('range')
  const range = header && /^bytes=(\d*)-(\d*)$/i.exec(header)
  if (header && (!range || (!range[1] && !range[2]))) return fetch(request)
  const response = await cachedMedia(request.url)
  if (!range || response.status !== 200) return response

  // Safari can request only the first two bytes before it starts playback.
  const bytes = await response.arrayBuffer()
  const size = bytes.byteLength
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  }
  return new Response(bytes.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': response.headers.get('content-type') ?? 'video/mp4',
    'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
  } })
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName)
    .then(cache => cache.addAll([...shell].map(url => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    // A page still starting up may be requesting the previous release's hashed files.
    keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).slice(0, -1).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()))
})

async function shellResponse(request, url, navigation) {
  const cache = await caches.open(cacheName).catch(() => null)
  if (navigation) {
    const saved = await cache?.match(shellDocument)
    if (saved && !url.searchParams.has('helpeat-retry')) return saved
    const fresh = await fetch(request, { cache: 'reload' }).catch(() => null)
    return (fresh?.ok ? fresh : saved ?? fresh) ?? Response.error()
  }

  const saved = await cache?.match(url.href)
  if (saved) return saved
  if (url.pathname.startsWith(assetPath)) {
    const keys = await caches.keys().catch(() => [])
    const previous = keys.find(key => key.startsWith(cachePrefix) && key !== cacheName)
    const previousAsset = previous && await caches.match(url.href, { cacheName: previous })
    if (previousAsset) return previousAsset
  }
  return fetch(request)
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return
  if (media.has(url.href)) {
    event.respondWith(mediaResponse(event.request))
    return
  }
  const navigation = event.request.mode === 'navigate'
    && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')
  if (!navigation && !shell.has(url.href) && !url.pathname.startsWith(assetPath)) return
  event.respondWith(shellResponse(event.request, url, navigation))
})
self.addEventListener('push', event => {
  try {
    const data = event.data?.json()
    if (typeof data?.body !== 'string' || !data.body || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)
      || !['breakfast', 'lunch', 'dinner'].includes(data.meal)) return
    event.waitUntil(self.registration.showNotification(appName, {
      body: data.body.replace('Helpeat', appName),
      icon: new URL('icon-192.png', scope).href, badge: new URL('icon-192.png', scope).href,
      tag: data.test ? 'helpeat-test' : data.date + '-' + data.meal,
      data: '?date=' + data.date + '&meal=' + data.meal + '#today',
    }))
  } catch {
    // Ignore malformed notification payloads.
  }
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const url = new URL(event.notification.data, scope)
    if (url.origin !== self.location.origin || url.pathname !== scope.pathname) return
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find(client => {
      const current = new URL(client.url)
      return current.pathname === scope.pathname && current.searchParams.get('mode') !== 'demo'
    })
    if (existing) {
      try {
        const client = await existing.navigate(url.href)
        if (client) return client.focus()
      } catch {
        // Some mobile browsers cannot navigate a suspended window.
      }
    }
    return self.clients.openWindow(url.href)
  })())
})
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(clients => {
    for (const client of clients) client.postMessage({ type: 'helpeat-push-changed' })
  }))
})
