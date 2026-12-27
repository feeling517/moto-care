// 改版時把 VERSION 改成和 version.js 一樣，手機才會抓到新版。
const VERSION = '1.1.0';
const PREFIX = 'moto-care-', CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'version.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
// 新版先下載好備用，按「立即更新」或 App 全部關閉後才換上
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => caches.has(PREFIX + 'v2')).then(old => old && self.skipWaiting())));   // 1.0.0 沒有更新按鈕，直接換上
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.searchParams.has('fresh')) return;   // fresh＝查新版，直接連網
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request, { ignoreSearch: true })) ?? (e.request.mode === 'navigate' ? await c.match('./') : null) ?? fetch(e.request)));
});
