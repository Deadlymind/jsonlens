// For one day this app kept itself on the device with a service worker. It no longer does.
// This one takes the place of the old worker, removes what that one kept, and then itself.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("loadout-")) await caches.delete(name);
      }
      await self.registration.unregister();
    })(),
  );
});
