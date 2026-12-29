/**
 * Gera o código do service worker no build (ver vite.config.ts), no mesmo
 * padrão aprovado no Preço Certo: service worker próprio enxuto, sem
 * Workbox. O app não tem rotas de servidor nem conteúdo dinâmico — os
 * dados financeiros ficam no IndexedDB e NUNCA entram no cache; o offline
 * é só o app shell (HTML/JS/CSS/ícones/manifest).
 *
 * Estratégia:
 * - install: precache do app shell (URLs relativas ao escopo do SW).
 * - activate: apaga caches de versões anteriores e assume as páginas.
 *   NÃO chama skipWaiting sozinho: a nova versão espera o usuário tocar
 *   em "Atualizar" (mensagem SKIP_WAITING), sem quebrar a sessão aberta.
 * - navegação: rede primeiro (HTML novo quando online), cache offline.
 * - demais GETs da mesma origem: cache primeiro (assets têm hash no
 *   nome), rede como fallback e guarda no cache.
 */
export function buildServiceWorker(precacheUrls: string[], version: string): string {
  return `// Grana Clara — service worker gerado no build. Não edite à mão.
const CACHE_NAME = 'grana-clara-${version}'
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put('index.html', copy))
          return response
        })
        .catch(() => caches.match('index.html')),
    )
    return
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
        }
        return response
      })
    }),
  )
})
`
}
