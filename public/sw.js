// Bump the version when caching rules change; older caches are deleted on activation.
const STATIC_CACHE = "ledgerflow-static-v2";
const API_CACHE = "ledgerflow-api-v2"; // also cleared by the page on sign-out (src/lib/client.ts)

const PRECACHE_URLS = ["/", "/manifest.json", "/icon.svg", "/icons/icon-192.png"];
const API_WAIT_MS = 6000;
const PAGE_WAIT_MS = 4000;
const MAX_API_ENTRIES = 60;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC_CACHE && k !== API_CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

/** Screens worth keeping for offline reading. Never sign-in, admin, exports, searches or extra pages. */
function isCacheableApi(url) {
  if (!url.pathname.startsWith("/api/")) return false;
  if (/^\/api\/(auth|admin|export|health)/.test(url.pathname)) return false;
  return !url.searchParams.get("q") && !url.searchParams.get("offset");
}

const isAsset = (url) => url.pathname.startsWith("/_next/static/") || PRECACHE_URLS.includes(url.pathname);

async function store(cacheName, request, response) {
  if (!response.ok) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
  if (cacheName !== API_CACHE) return;
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_API_ENTRIES)).map((k) => cache.delete(k)));
}

/** Marks a saved copy, so the page can say that it is not live. */
function asSavedCopy(response) {
  const headers = new Headers(response.headers);
  headers.set("X-LedgerFlow-Saved-Copy", "1");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Network first. Uses the saved copy when the network fails, or is slower than `waitMs`. */
async function networkFirst(event, cacheName, cacheKey, waitMs) {
  const live = fetch(event.request).then((response) => {
    event.waitUntil(store(cacheName, cacheKey, response.clone()));
    return response;
  });
  live.catch(() => {}); // handled below; avoids an unhandled rejection when the timer wins
  const saved = await caches.match(cacheKey);
  if (!saved) return live;
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), waitMs));
  const winner = await Promise.race([live, timeout]).catch(() => null);
  return winner ?? asSavedCopy(saved);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (url.pathname === "/") event.respondWith(networkFirst(event, STATIC_CACHE, "/", PAGE_WAIT_MS));
    return;
  }
  if (isCacheableApi(url)) {
    event.respondWith(networkFirst(event, API_CACHE, request.url, API_WAIT_MS));
    return;
  }
  if (isAsset(url)) {
    // Build files have a hash in their name, so a saved copy never goes stale.
    event.respondWith(
      caches.match(request).then(
        (saved) =>
          saved ||
          fetch(request).then((response) => {
            event.waitUntil(store(STATIC_CACHE, request, response.clone()));
            return response;
          })
      )
    );
  }
});

// The first visit loads files before this worker exists. The page sends their addresses to save too.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "save-for-offline") return;
  event.waitUntil(
    Promise.all(
      event.data.urls.map(async (raw) => {
        const url = new URL(raw);
        const cacheName = isAsset(url) ? STATIC_CACHE : isCacheableApi(url) ? API_CACHE : null;
        if (!cacheName || url.origin !== self.location.origin || (await caches.match(raw))) return;
        await fetch(raw)
          .then((response) => store(cacheName, raw, response))
          .catch(() => {});
      })
    )
  );
});
