// Input: 浏览器 fetch 事件（静态壳资源）
// Output: 静态壳缓存命中响应（离线可用 UI），API/WS 永不缓存
// Pos: PWA-02 离线能力核心；版本号变更即换缓存空间
const CACHE_NAME = 'dsh-mobile-v1'
const SHELL_ASSETS = ['/mobile', '/manifest.json', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  // API 与附件永远走网络（实时性优先，不缓存）
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/attachments/') || url.pathname === '/ws') return

  // 静态壳：网络优先，失败回退缓存（离线可打开 UI）
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {})
        }
        return res
      })
      .catch(() => caches.match(event.request).then((hit) => hit ?? caches.match('/mobile'))),
  )
})
