// Shows notifications when the app is closed. It doesn't store any pages or farm data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* show the default below */ }
  e.waitUntil(self.registration.showNotification(m.title || "Bakahan", {
    body: m.body || "Open the app to see what's new.", icon: "/icon-192.png", data: { url: m.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    open.postMessage({ go: new URL(url).hash });
  })());
});
