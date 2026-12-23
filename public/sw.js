// LIWA ya no guarda páginas ni datos en el dispositivo. Este archivo sustituye al
// service worker anterior en los equipos que lo tenían: borra sus copias y se retira.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister())
  );
});
