/*
 * Chestlist service worker (ADR-037).
 * Caches only the app's own files so Chestlist opens without a connection.
 * Never caches /api, sign-in or any personal data: those always go to the network.
 */
const VERSION = 'chestlist-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const MAX_ASSETS = 80;
const SHELL = [
  '/',
  '/offline.html',
  '/theme-init.js',
  '/icons/icon-192.png',
  '/manifest.webmanifest',
];
// Built files are stored by URL; the browser's request headers (e.g. Vary: Origin) don't matter.
const MATCH = { ignoreVary: true, ignoreSearch: false };

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(SHELL);
      // Also save the built files the page loads first, so the very first visit works offline.
      const page = await shell.match('/');
      const html = page ? await page.text() : '';
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      if (!assets.length) return;
      const assetCache = await caches.open(ASSET_CACHE);
      await assetCache.addAll(assets);
      // Fonts are named inside the stylesheet; save the woff2 files too.
      for (const css of assets.filter((a) => a.endsWith('.css'))) {
        const res = await assetCache.match(css);
        const text = res ? await res.text() : '';
        const fonts = [...text.matchAll(/url\((\/assets\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
        await assetCache.addAll([...new Set(fonts)]).catch(() => undefined);
      }
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => !n.startsWith(VERSION)).map((n) => caches.delete(n)))
      )
      .then(() => self.clients.claim())
  );
});

const NEVER_CACHE = /^\/(api|auth|integrations|rest|storage)(\/|$)/;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || NEVER_CACHE.test(url.pathname)) return;

  // Pages: always try the network for the newest app; fall back to the saved shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && (url.pathname === '/' || !url.pathname.includes('.'))) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(async () => {
          const ownPage = /^\/(privacy|terms)(\.html)?$/.test(url.pathname);
          const shell = ownPage ? null : await caches.match('/');
          if (shell && !/\.(html)$/.test(url.pathname)) return shell;
          return (await caches.match(url.pathname)) || caches.match('/offline.html');
        })
    );
    return;
  }

  // Built files have a content hash in their name, so a cached copy never goes stale.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request, MATCH).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(ASSET_CACHE).then(async (c) => {
                await c.put(request, copy);
                const keys = await c.keys();
                for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) {
                  await c.delete(old);
                }
              });
            }
            return res;
          })
      )
    );
    return;
  }

  // Icons, manifest and other small public files: cached copy first, refreshed in the background.
  if (/^\/(icons\/|icons3d\/|manifest\.webmanifest$|theme-init\.js$|offline\.html$)/.test(url.pathname)) {
    event.respondWith(
      caches.match(request, MATCH).then((hit) => {
        const fresh = fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
          .catch(() => hit);
        return hit || fresh;
      })
    );
  }
});

// ---------------------------------------------------------------------------
// Reminders (ADR-039): show a pushed notification; tapping it opens the right screen.
// ---------------------------------------------------------------------------
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Chestlist', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Chestlist';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/shortcut-96.png',
      tag: data.tag || 'chestlist',
      renotify: Boolean(data.tag),
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
