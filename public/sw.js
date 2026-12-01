const CACHE = "ritual-web-v17";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./ritual.js",
  "./kjv-data.js",
  "./manifest.webmanifest",
  "./media/ritual-bg-placeholder.jpg",
  "./media/levi-seraph.png?v=20261126",
  "./vendor/butterchurn.min.js",
  "./vendor/supabase.min.js",
  "./auth.js",
  "./supabase-config.js",
  "./powersync-config.js",
  "./powersync.js",
  "./engine/ritual-viz.js"
];

self.addEventListener("install", (event) => {
  // Per-asset resilience: one missing asset must never abort the install and
  // strand the page on an old cache.
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.allSettled(ASSETS.map((a) => cache.add(a)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  // Network-first for HTML/JS to pick up deploys; cache-first for large data
  const url = new URL(event.request.url);
  const netFirst = url.pathname.endsWith(".html") || url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.endsWith(".wasm") || url.pathname === "/" || url.pathname.startsWith("/api/");
  if (netFirst) {
    event.respondWith(
      fetch(event.request).then((res) => {
        if (res.ok) { const c = res.clone(); caches.open(CACHE).then((cache) => cache.put(event.request, c)); }
        return res;
      }).catch(() => caches.match(event.request))  // never cache error responses
    );
  } else {
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
  }
});
