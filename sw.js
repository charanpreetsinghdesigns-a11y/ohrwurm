// Offline cache: the whole app works without internet after the first load.
importScripts("content/media.js"); // PHOTOS: pre-fetched word photos to keep offline
const CACHE = "ohrwurm-v11";
const FILES = ["./", "index.html", "styles.css", "tokens.css", "coach.js", "teacher.js", "music.js", "exercises.js", "app.js", "data.js", "fsrs.js", "content/media.js", "manifest.webmanifest",
  "vendor/fonts/fonts.css", "vendor/fonts/inter-latin.woff2", "vendor/fonts/inter-latin-ext.woff2", "vendor/fonts/manrope-latin.woff2", "vendor/fonts/manrope-latin-ext.woff2",
  "vendor/phosphor/regular/style.css", "vendor/phosphor/regular/Phosphor.woff2", "vendor/phosphor/duotone/style.css", "vendor/phosphor/duotone/Phosphor-Duotone.woff2",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png",
  ...Object.values(typeof PHOTOS === "object" ? PHOTOS : {}).map(p => p.src).filter(s => !/^https?:/.test(s))];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin !== location.origin) {
    // Hotlinked photos (e.g. Unsplash): keep a copy so they show offline. Never cache API calls.
    if (e.request.destination === "image") e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })));
    return;
  }
  // network first (so updates arrive), cache as fallback (so it works offline)
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});
