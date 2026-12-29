/*
 * QuoteCraft service worker. Deliberately small: it makes the app installable and shows a clear offline page.
 *
 * It NEVER stores pages, API replies, PDFs, shared links or anything belonging to a person. The only things kept on the
 * device are the public offline page, the app icons and the hashed, immutable files under /_next/static/ (scripts,
 * styles, fonts), which are the same for everyone. Everything under /api/ goes straight to the network, untouched.
 */
const VERSION = "v1";
const PREFIX = "qc-";
const CACHE = PREFIX + "static-" + VERSION;
const OFFLINE = "/offline";
const ICONS = ["/pwa-icons/icon-192.png", "/pwa-icons/icon-512.png", "/pwa-icons/apple-180.png"];
const STATIC_FILE = /\/_next\/static\/[^"'\\\s)>]+/g;

async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch(OFFLINE, { cache: "reload" });
  if (!res.ok) throw new Error("offline page unavailable");
  const html = await res.clone().text();
  await cache.put(OFFLINE, res);
  // The offline page needs its own styles and fonts to look right with no connection.
  const files = Array.from(new Set(html.match(STATIC_FILE) || []));
  await Promise.all(files.concat(ICONS).map((url) => cache.add(url).catch(() => undefined)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))),
  );
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function offlinePage() {
  const cache = await caches.open(CACHE);
  return (await cache.match(OFFLINE)) || new Response("You are offline. Please try again when you are connected.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path === "/sw.js") return; // untouched: the browser handles it as if there were no worker
  if (request.mode === "navigate") {
    // Pages always come from the network. Only when it cannot be reached do we show the offline page.
    event.respondWith(fetch(request).catch(offlinePage));
    return;
  }
  if (path.startsWith("/_next/static/") || path.startsWith("/pwa-icons/")) {
    event.respondWith(cacheFirst(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-caches") {
    event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX)).map((n) => caches.delete(n)))));
  }
});
