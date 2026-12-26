// Removes the service worker from phones that already have it. Not used by the
// app: only for a rollback, see "Removing the service worker" in CLAUDE.md.
//
// Served as /sw.js, it replaces the installed one, deletes the saved app and
// unregisters itself, so the next open comes from the network. Saved rates, the
// amount and the DollarApp calibration (localStorage) are kept. It doesn't reload
// open pages: that could wipe what is being typed, or loop.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => self.registration.unregister())
  );
});
