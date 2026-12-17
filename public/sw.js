const CACHE_NAME = 'zerohassle-v5';
const STATIC_ASSETS = [
  '/favicon.png',
  '/manifest.json',
  '/pwa-icon-192.png',
  '/pwa-icon-512.png',
];

// Install event - cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Message handler for skip waiting
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Helper: Check if request is a navigation request
function isNavigationRequest(request) {
  return (
    request.mode === 'navigate' ||
    (request.method === 'GET' && request.headers.get('accept')?.includes('text/html'))
  );
}

// Helper: Check if request is for a static asset
function isStaticAsset(url) {
  return (
    url.includes('/assets/') ||
    url.endsWith('.js') ||
    url.endsWith('.css') ||
    url.endsWith('.png') ||
    url.endsWith('.jpg') ||
    url.endsWith('.webp') ||
    url.endsWith('.svg') ||
    url.endsWith('.woff') ||
    url.endsWith('.woff2')
  );
}

// Fetch event - network-first for navigation, cache-first for assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  
  // Skip non-GET requests
  if (request.method !== 'GET') return;
  
  // Skip cross-origin requests
  if (!request.url.startsWith(self.location.origin)) return;

  // Skip API/function calls
  if (request.url.includes('/functions/') || request.url.includes('/rest/')) return;

  // Navigation requests: NETWORK-FIRST (prevents stale HTML → missing chunks)
  if (isNavigationRequest(request)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Cache the fresh HTML for offline use
          if (response.ok) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return response;
        })
        .catch(() => {
          // Offline fallback: serve cached HTML
          return caches.match(request).then((cachedResponse) => {
            if (cachedResponse) return cachedResponse;
            // Ultimate fallback to index
            return caches.match('/index.html');
          });
        })
    );
    return;
  }

  // Static assets: CACHE-FIRST with background update (stale-while-revalidate)
  if (isStaticAsset(request.url)) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const fetchPromise = fetch(request)
          .then((response) => {
            if (response.ok) {
              const responseClone = response.clone();
              caches.open(CACHE_NAME).then((cache) => {
                cache.put(request, responseClone);
              });
            }
            return response;
          })
          .catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // Everything else: network only (no caching)
  event.respondWith(fetch(request));
});

// Push notification event
self.addEventListener('push', (event) => {
  console.log('[SW] Push received:', event);
  
  let data = {
    title: 'New Support Request',
    body: 'A customer needs help!',
    icon: '/pwa-icon-192.png',
    badge: '/favicon.png',
    data: {}
  };

  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch (e) {
    console.error('[SW] Error parsing push data:', e);
  }

  const options = {
    body: data.body,
    icon: data.icon,
    badge: data.badge,
    vibrate: [200, 100, 200],
    tag: 'support-request',
    renotify: true,
    requireInteraction: true,
    data: data.data,
    actions: [
      { action: 'reply', title: 'Reply' },
      { action: 'dismiss', title: 'Dismiss' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// Notification click event - handles "Reply" (and notification body tap)
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification click:', event.action, event.notification.data);

  const action = event.action || '';
  const notifData = event.notification?.data || {};

  event.notification.close();

  // Explicit dismiss action
  if (action === 'dismiss') return;

  // Build target path - prefer relative paths to ensure same-origin
  let rawTarget = '/support-dashboard';

  if (notifData.url) {
    rawTarget = notifData.url;
  } else if (notifData.sessionId) {
    const session = encodeURIComponent(String(notifData.sessionId));
    const conversation = notifData.conversationId
      ? `&conversation=${encodeURIComponent(String(notifData.conversationId))}`
      : '';
    rawTarget = `/support-dashboard?session=${session}${conversation}`;
  }

  // Parse and normalize to same-origin URL
  let targetUrl = new URL('/support-dashboard', self.location.origin).href;
  try {
    const parsed = new URL(rawTarget, self.location.origin);
    targetUrl =
      parsed.origin === self.location.origin
        ? parsed.href
        : new URL(parsed.pathname + parsed.search + parsed.hash, self.location.origin).href;
  } catch (e) {
    console.error('[SW] Failed to parse URL:', rawTarget, e);
  }

  console.log('[SW] Final target URL:', targetUrl);

  event.waitUntil(
    (async () => {
      try {
        // Android/Chrome is most reliable when we always attempt openWindow for action buttons.
        if (clients.openWindow) {
          const opened = await clients.openWindow(targetUrl);
          if (opened) {
            // IMPORTANT: Do NOT postMessage OPEN_SESSION here.
            // The window was opened with the correct URL already; sending OPEN_SESSION causes
            // a second navigation (reload) in the client, which can duplicate join/toast behavior.
            await opened.focus?.();
            return;
          }
        }

        // Fallback: focus an existing client
        const clientList = await clients.matchAll({ type: 'window', includeUncontrolled: true });
        const targetClient = clientList[0];
        if (targetClient) {
          if (notifData.sessionId) {
            targetClient.postMessage({
              type: 'OPEN_SESSION',
              sessionId: notifData.sessionId,
              conversationId: notifData.conversationId,
            });
          }
          await targetClient.focus();
        }
      } catch (err) {
        console.error('[SW] Error handling notification click:', err);
      }
    })()
  );
});
