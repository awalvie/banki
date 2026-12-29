// banki's service worker. The build (vite.config.ts) puts `VERSION` and `FILES` above this text
// and writes it to dist/sw.js. See docs/adr/0005-offline.md.
/* global VERSION, FILES */
const scope = self.registration.scope;
const PREFIX = `banki|${scope}|`;
const CACHE = PREFIX + VERSION;
const INDEX = scope;

// All or nothing: every file must arrive with the bytes of this build, else this version is dropped
// and the old one stays. No skipWaiting here: an open page keeps its version until the user says.
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await Promise.all(FILES.map(async ([path, integrity]) => {
        const url = new URL(path, scope).href;
        const response = await fetch(url, { cache: "reload", integrity });
        if (!response.ok || response.redirected) throw new Error(`banki: cannot keep ${url}`);
        await cache.put(url, response);
      }));
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const busy = () => self.registration.installing || self.registration.waiting;

// Remove old versions, but only when one window is open: another may still run an old one.
async function tidy() {
  if (busy()) return;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (busy() || windows.filter((w) => w.url.startsWith(scope)).length > 1) return;
  const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
}

self.addEventListener("message", (event) => {
  if (event.data === "skip") void self.skipWaiting();
  if (event.data === "tidy") event.waitUntil(tidy());
});

// This version first, then the older ones: a tab that has not reloaded asks for its old files.
async function kept(url) {
  const options = { ignoreSearch: true, ignoreVary: true };
  const mine = await (await caches.open(CACHE)).match(url, options);
  if (mine) return mine;
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    const hit = await (await caches.open(name)).match(url, options);
    if (hit) return hit;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  const path = request.url.split(/[?#]/)[0];
  // Sync and logins (ADR 0018): never kept, never answered from here.
  if (path === `${scope}api` || path.startsWith(`${scope}api/`)) return;
  if (request.mode === "navigate") {
    // Only the app's own page and its licence texts. Any other address goes to the server.
    if (path === scope || path === `${scope}index.html`) event.respondWith(kept(INDEX).then((hit) => hit ?? fetch(request)));
    if (path === `${scope}licences.txt`) event.respondWith(kept(path).then((hit) => hit ?? fetch(request)));
    return;
  }
  event.respondWith(kept(request.url).then((hit) => hit ?? fetch(request)));
});
