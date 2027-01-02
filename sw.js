const CACHE_NAME = "dayblock-shell-v7";
const SHELL_FILES = [
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/sync.js",
  "/planner.js",
  "/arena.js",
  "/arena-data.js",
  "/arena-engine.js",
  "/arena-sprites.js",
  "/arena.css",
  "/gamification-config.js",
  "/supabase-config.js",
  "/manifest.webmanifest",
  "/assets/icons/dayblock.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Seuls les fichiers de l'application sont mis en cache, jamais les données Supabase ni l'API.
  const isAppFile = url.origin === self.location.origin && !url.pathname.startsWith("/api/");
  const isLibrary = ["esm.sh", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname);
  if (event.request.method !== "GET" || (!isAppFile && !isLibrary)) return;
  // Réseau d'abord, cache seulement hors ligne.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request)),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() || {};
  } catch {
    data = { title: "Dayblock", body: "Une tâche commence." };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Dayblock", {
      body: data.body || "Une tâche commence.",
      icon: "/assets/icons/dayblock-192.png",
      badge: "/assets/icons/dayblock-192.png",
      data: { url: data.url || "/#aujourd-hui" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      const url = event.notification.data?.url || "/#aujourd-hui";
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    }),
  );
});
