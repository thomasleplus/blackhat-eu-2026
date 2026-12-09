// Offline support: serve from the cache immediately, refresh the cache in the background
// (stale-while-revalidate). An update therefore shows up on the second load after a deploy.

const CACHE = "blackhat-eu-2026-v6";
const FILES = [
  "./",
  "index.html",
  "app.css",
  "js/app.js",
  "js/ics.js",
  "js/schedule.js",
  "js/store.js",
  "data/sessions.json",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
];
// Cached when present, but a missing one must not fail the install.
const OPTIONAL = ["data/floor-plan.png"];

self.addEventListener("install", (event) => {
  // "reload" bypasses the HTTP cache so a new version never starts from stale files.
  const requests = FILES.map((f) => new Request(f, { cache: "reload" }));
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all([
          cache.addAll(requests),
          ...OPTIONAL.map((f) =>
            cache.add(new Request(f, { cache: "reload" })).catch(() => {}),
          ),
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    new URL(request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // ignoreSearch: "?now=..." debugging URLs still match the cached page.
      const cached = await cache.match(request, { ignoreSearch: true });
      // "no-cache" revalidates with the server, so the HTTP cache cannot hand back a stale copy.
      const fresh = fetch(request, { cache: "no-cache" })
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached ?? Response.error());
      if (cached) {
        event.waitUntil(fresh);
        return cached;
      }
      return fresh;
    })(),
  );
});
