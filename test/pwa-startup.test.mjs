import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const origin = 'https://ngpcao-spec.github.io'
const scope = origin + '/helpeat/'
const prefix = 'helpeat-shell:/helpeat/:'
const worker = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8')

function startWorker() {
  const listeners = new Map()
  const fetched = []
  const previous = 'assets/index-previous.js'
  const cachesByName = new Map([
    [prefix + 'older', new Map()],
    [prefix + 'previous', new Map([[scope + previous, new Response('previous JavaScript')]])],
    [prefix + 'next', new Map([[scope + 'app-shell-next.html', new Response('installed HTML')]])],
    ['other-app', new Map()],
  ])
  const self = {
    registration: { scope }, location: { origin },
    addEventListener: (name, listener) => listeners.set(name, listener),
    clients: { claim() {} },
  }
  const caches = {
    keys: async () => [...cachesByName.keys()],
    delete: async key => cachesByName.delete(key),
    open: async key => ({ match: async url => cachesByName.get(key)?.get(url)?.clone() }),
    match: async (url, { cacheName }) => cachesByName.get(cacheName)?.get(url)?.clone(),
  }
  async function fetch(request, options) {
    fetched.push({ url: request.url, options })
    return new Response('missing', { status: 404 })
  }
  runInNewContext(worker.replace("const release = 'source'", "const release = 'next'"),
    { self, caches, fetch, URL, Response })
  return { caches, previous, fetched,
    activate() {
      let pending
      listeners.get('activate')({ waitUntil: value => { pending = value } })
      return pending
    },
    request(path, mode = 'navigate') {
      let response
      listeners.get('fetch')({
        request: { url: new URL(path, scope).href, mode, method: 'GET' },
        respondWith: value => { response = value },
      })
      return response
    },
  }
}

test('PWA loads its installed HTML, independently of a stale network and the launch parameters', async () => {
  const worker = startWorker()
  assert.equal(await (await worker.request('?mode=real&code=example')).text(), 'installed HTML')
  assert.equal(await (await worker.request('index.html?mode=demo')).text(), 'installed HTML')
  assert.equal(worker.fetched.length, 0)
  assert.equal(worker.request('pilot-v12/'), undefined)
  assert.equal(worker.request('https://example.test/auth'), undefined)
})

test('PWA recovery bypasses the HTTP cache and falls back to the installed HTML on a 404', async () => {
  const worker = startWorker()
  assert.equal(await (await worker.request('?mode=real&helpeat-retry=1')).text(), 'installed HTML')
  assert.equal(worker.fetched[0].options.cache, 'reload')
  assert.equal(worker.fetched[0].url, scope + '?mode=real&helpeat-retry=1')
})

test('PWA update keeps the previous hashed bundle available while discarding older Helpeat caches', async () => {
  const worker = startWorker()
  await worker.activate()
  assert.deepEqual(await worker.caches.keys(), [prefix + 'previous', prefix + 'next', 'other-app'])
  assert.equal(await (await worker.request(worker.previous, 'cors')).text(), 'previous JavaScript')
  assert.equal(worker.fetched.length, 0)
})
