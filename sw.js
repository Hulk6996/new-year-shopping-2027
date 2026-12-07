const BUILD = "ny27-v6-20261207.1";
const CURRENT = BUILD + "-core";
const MEDIA = BUILD + "-media";
const scope = new URL(self.registration.scope);
const shell = new URL("index.html",scope).href;
const required = [
  "index.html","manifest.webmanifest","assets/icon.svg","assets/app-192.png","assets/app-512.png",
  "assets/styles.css","assets/app.js","assets/data.js","assets/model.js","assets/prices.js","assets/planner.js",
  "assets/state-io.js","assets/plan-ui.js","assets/family-config.js","assets/family-data.js","assets/family-ui.js","assets/family-realtime.js",
  "assets/library.js","assets/photos.js","assets/groups.js","assets/editor-ui.js",
  "assets/fonts/manrope-cyrillic.woff2","assets/fonts/manrope-latin.woff2",
  "assets/fonts/playfair-cyrillic.woff2","assets/fonts/playfair-latin.woff2",
  "assets/food/table-mobile.webp","assets/food/table.webp",
  ...["caesar","caviar","crab","drinks","fish","fries","fruit","gratin","olivier","roast","roll","shuba","snacks","wedges"]
    .map(name => "assets/food/" + name + "-thumb.webp"),
].map(path => new Request(new URL(path,scope),{cache:"reload"}));

self.addEventListener("install",event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CURRENT);
    await cache.addAll(required);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate",event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("ny27-") && key !== CURRENT && key !== MEDIA).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch",event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (/\/(auth|rest|storage)\/v1\//.test(url.pathname)) return;
  if (request.mode === "navigate") {
    event.respondWith(fromNetwork(request,CURRENT,shell));
    return;
  }
  if (!url.pathname.startsWith(scope.pathname + "assets/") && !url.pathname.endsWith("/manifest.webmanifest")) return;
  if (url.pathname.endsWith(".webp")) event.respondWith(photo(request));
  else event.respondWith(fromNetwork(request,CURRENT,request));
});

async function fromNetwork(request,cacheName,key) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request,{ signal:AbortSignal.timeout(4200) });
    if (response.ok && response.type === "basic") {
      await cache.put(key,response.clone());
      return response;
    }
  } catch { /* use the current offline version */ }
  return (await cache.match(key)) || Response.error();
}

async function photo(request) {
  const core = await caches.open(CURRENT);
  const response = await core.match(request);
  if (response) return response;
  const cache = await caches.open(MEDIA);
  const old = await cache.match(request);
  if (old) return old;
  try {
    const fetched = await fetch(request);
    if (fetched.ok && fetched.type === "basic") await cache.put(request,fetched.clone());
    if (fetched.ok) return fetched;
  } catch { /* use the smaller local image */ }
  const thumbnail = request.url.replace(/(?<!-thumb)\.webp$/,"-thumb.webp");
  return (await core.match(thumbnail)) || Response.error();
}
