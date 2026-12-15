// DCPL 2.0 Service Worker Push, Deep-Link & Cache Cleanup Extension
// Imported into the Workbox service worker via importScripts

const LEGACY_CACHE_NAMES = new Set([
  'dcpl-backgrounds-cache',
  'dcpl-firebase-media-cache',
  'google-fonts-cache',
  'gstatic-fonts-cache',
]);

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                LEGACY_CACHE_NAMES.has(key) ||
                /^workbox-precache-v2-/.test(key) ||
                (/^dcpl-/.test(key) && !key.includes('-v5')),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .catch(() => {}),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {
    title: 'DCPL Tournament Update',
    body: 'New update available in DCPL 2.0.',
    targetPath: '/?view=community&tab=notifications',
    dedupeKey: 'dcpl-update',
  };

  try {
    const parsed = event.data.json();
    const rawTarget = typeof parsed.targetPath === 'string' ? parsed.targetPath.trim() : '';
    const safeTarget =
      rawTarget.startsWith('/') && !rawTarget.startsWith('//')
        ? rawTarget
        : payload.targetPath;
    payload = {
      title: parsed.title || payload.title,
      body: parsed.body || payload.body,
      targetPath: safeTarget,
      dedupeKey: parsed.dedupeKey || parsed.tag || `dcpl-${Date.now()}`,
    };
  } catch {
    payload.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.dedupeKey,
      renotify: false,
      vibrate: [120, 60, 120],
      data: {
        targetPath: payload.targetPath,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawPath = (event.notification.data && event.notification.data.targetPath) || '/';
  const targetPath =
    typeof rawPath === 'string' && rawPath.startsWith('/') && !rawPath.startsWith('//')
      ? rawPath
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetPath);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    }),
  );
});
