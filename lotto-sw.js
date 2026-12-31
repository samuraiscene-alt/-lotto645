const cacheName = "lotto645-sync-v5";
const resources = [
  "./", "./style.css?v=20261231-reduction-controls", "./app.js?v=20261231-reduction-controls",
  "./lotto-sync.js?v=4", "./supabase-config.js", "./manifest.json",
  "./lotto_data.json", "./rarity_model.json", "./lotto_analysis_history.json", "./lotto_number_reduction_history.json",
  "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png",
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(resources)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("lotto645-sync-") && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  const root = new URL(self.registration.scope);
  const navigation = event.request.mode === "navigate" && url.pathname === root.pathname;
  if (navigation && url.search) return;
  url.searchParams.delete("t");
  const resource = resources.some(path => new URL(path, root).href === url.href);
  if (!navigation && !resource) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        await cache.put(url.href, response.clone());
        return response;
      }
      return (await cache.match(url.href)) || response;
    } catch (error) {
      const saved = await cache.match(url.href);
      if (saved) return saved;
      throw error;
    }
  })());
});
