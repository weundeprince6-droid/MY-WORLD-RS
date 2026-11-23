/* Service worker isolé réservé aux notifications push de Lecteur Pro.
   Il ne remplace pas le service worker hors-ligne de MY WORLD RS. */
importScripts(
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js'
);

firebase.initializeApp({
  apiKey: 'AIzaSyCmTqeg6EByQCns7HpVi9PV0EdVObRR4ck',
  authDomain: 'my-world-rs.firebaseapp.com',
  projectId: 'my-world-rs',
  storageBucket: 'my-world-rs.firebasestorage.app',
  messagingSenderId: '90992521092',
  appId: '1:90992521092:web:be60f591a332c114a5f7d1'
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  const title = notification.title || data.title || '⚽ BUT !';
  const options = {
    body: notification.body || data.body || 'Un but vient d’être marqué dans un match en direct.',
    icon: '../icone-192.png',
    badge: '../icone-192.png',
    tag: data.tag || ('lecteur-pro-but-' + Date.now()),
    renotify: true,
    data: { url: data.url || '../television.html' }
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '../television.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
