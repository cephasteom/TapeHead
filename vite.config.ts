import { readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// Files the service worker does not precache: the bundled samples are large and are stored in IndexedDB
// on the first visit anyway (default-audio.ts), and the share image is only for link previews.
const SKIP = [/^audio\//, /^og-image\.png$/, /^sw\.js$/]

// After a build, writes dist/sw.js with every built file listed, so the whole app loads offline.
// The list is the cache's version: a new build gives a new cache, and the old one is dropped.
function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const files = (readdirSync(outDir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => relative(outDir, join(entry.parentPath, entry.name)).split('\\').join('/'))
        .filter((file) => !SKIP.some((pattern) => pattern.test(file)))
        .sort()
      const version = files.join('|').split('').reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)
      writeFileSync(join(outDir, 'sw.js'), swSource(files, version))
    },
  }
}

const swSource = (files: string[], version: string) => `const CACHE = 'tapehead-${version}'
const FILES = ${JSON.stringify(files)}.map((file) => new URL(file, self.registration.scope).href)
const INDEX = new URL('index.html', self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('tapehead-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  // Pages come from the network when it is there, so a new build shows at once; offline, from the cache.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(INDEX)))
    return
  }
  // Built files have hashed names, so a cached copy is never stale.
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)))
})
`

export default defineConfig({
  plugins: [serviceWorker()],
})
