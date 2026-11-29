/*
 * Service worker do Zunogrid: só notificações (push de todos os apps: Conversas e a central, notifications/service.ts). Não guarda páginas em cache: o app continua
 * sempre vindo do servidor. O servidor manda { title, body, tag, url } (apps/server/src/chat/notify.ts, sendPushTo).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Zunogrid', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Zunogrid';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'Nova mensagem',
      tag: data.tag || undefined,
      renotify: !!data.tag,
      icon: '/icons/icon-180.png',
      badge: '/icons/icon-180.png',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const target = new URL(url, self.location.origin);
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === target.origin) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target.href).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
