/* eslint-disable no-undef */
function safePushRoute(raw) {
  if (typeof raw !== 'string') return '/owner';
  const path = raw.trim();
  const allowed = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@/?#%]*$/;
  if (!path.startsWith('/') || path.startsWith('//') ||
      !allowed.test(path) || /^\/[^/]*:/.test(path)) return '/owner';
  try {
    const url = new URL(path, self.location.origin);
    if (url.origin !== self.location.origin ||
        (url.pathname !== '/owner' && !url.pathname.startsWith('/owner/'))) {
      return '/owner';
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return '/owner';
  }
}

self.addEventListener('notificationclick', (event) => {
  event.stopImmediatePropagation?.();
  event.notification.close();
  const data = event.notification.data?.FCM_MSG?.data || event.notification.data || {};
  const route = safePushRoute(data.route || data.action_url);
  event.waitUntil((async () => {
    const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if (new URL(client.url).origin !== self.location.origin || !('focus' in client)) continue;
      if ('navigate' in client) await client.navigate(new URL(route, self.location.origin).href);
      else client.postMessage({ type: 'NOTIFICATION_CLICK', route });
      await client.focus();
      return;
    }
    return clients.openWindow(route);
  })());
});

self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(clients.claim()));

importScripts('https://www.gstatic.com/firebasejs/12.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging-compat.js');

const CONFIG_FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];

function workerConfig() {
  let parsed;
  try {
    const raw = new URLSearchParams(self.location.search || '').get('c');
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
  const config = {};
  if (!parsed || typeof parsed !== 'object') return config;
  for (const field of CONFIG_FIELDS) if (typeof parsed[field] === 'string') config[field] = parsed[field];
  return config;
}

const config = workerConfig();
firebase.initializeApp(config);

const messaging = config.projectId ? firebase.messaging() : null;

messaging?.onBackgroundMessage((payload) => {
  if (payload.notification) return;
  const data = payload.data || {};
  return self.registration.showNotification(data.title || 'Aleef', {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.messageId,
    data: { ...data, route: safePushRoute(data.route || data.action_url) },
  });
});
