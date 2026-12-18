/* global self, caches, fetch */
// Le cache est limité à la page d’aide hors connexion, sans réponse utilisateur.
const offline = '/offline.html'
const version = 'macrotrack-fallback-v1'
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.add(offline)))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('macrotrack-fallback-') && k !== version)
            .map((k) => caches.delete(k)),
        ),
      ),
  )
})
self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate' && event.request.method === 'GET') {
    event.respondWith(fetch(event.request).catch(() => caches.match(offline)))
  }
})
