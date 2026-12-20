/* Offline support: keep the app's own files, fetch fresh when online. */
var CACHE = "grimorio-v19";
var FILES = ["./", "index.html", "style.css?v=19", "i18n.js?v=19", "sim.js?v=19", "deck.js?v=19", "mana.js?v=19", "advisor.js?v=19", "app.js?v=19", "worker.js?v=19", "vendor/html-to-image.js?v=19", "vendor/jspdf.umd.min.js?v=19",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-180.png",
  "fonts/cinzel.woff2", "fonts/inter.woff2"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) {
    // App files: network first so updates arrive, cache when offline.
    e.respondWith(fetch(e.request).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return r;
    }).catch(function () {
      return caches.match(e.request, { ignoreSearch: false }).then(function (r) { return r || caches.match("index.html"); });
    }));
  } else if (url.hostname.endsWith("scryfall.io")) {
    // Card art: cache first.
    e.respondWith(caches.open(CACHE + "-img").then(function (c) {
      return c.match(e.request).then(function (hit) {
        return hit || fetch(e.request).then(function (r) { if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; });
      });
    }));
  }
});
