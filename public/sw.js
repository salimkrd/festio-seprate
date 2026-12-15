/* FESTIO PWA v1 Service Worker — static shell assets & branded offline fallback only. */

const CACHE_VERSION = 'v2';
const PRECACHE_NAME = `festio-precache-${CACHE_VERSION}`;
const STATIC_CACHE_NAME = `festio-static-${CACHE_VERSION}`;
const BRAND_CACHE_NAME = `festio-brand-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([PRECACHE_NAME, STATIC_CACHE_NAME, BRAND_CACHE_NAME]);

const OFFLINE_URL = '/offline';
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/brand/festio-app-icon.svg',
  '/brand/festio-logo.svg',
  '/brand/festio-favicon.svg',
];

function isCacheableStaticAsset(pathname) {
  return pathname.startsWith('/_next/static/');
}

function isCacheableBrandAsset(pathname) {
  return pathname.startsWith('/icons/') || pathname.startsWith('/brand/');
}

function shouldNeverIntercept(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_next/image') ||
    url.pathname.startsWith('/_next/webpack-hmr') ||
    url.pathname.startsWith('/_next/turbopack-hmr') ||
    url.pathname === '/sw.js' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/participant/manifest.webmanifest'
  ) {
    return true;
  }

  // Never cache Next.js App Router RSC payloads or dynamic data fetches.
  const accept = request.headers.get('accept') || '';
  if (
    url.searchParams.has('_rsc') ||
    request.headers.has('rsc') ||
    request.headers.has('next-router-state-tree') ||
    accept.includes('text/x-component')
  ) {
    return true;
  }

  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME).then(async (cache) => {
      await Promise.all(
        PRECACHE_ASSETS.map(async (assetUrl) => {
          try {
            const response = await fetch(new Request(assetUrl, { cache: 'reload' }));
            if (response.ok) {
              await cache.put(assetUrl, response);
            }
          } catch {
            // Skip individual optional precache failure cleanly.
          }
        })
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const existingKeys = await caches.keys();
      await Promise.all(
        existingKeys.map((key) => {
          if (key.startsWith('festio-') && !ACTIVE_CACHES.has(key)) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );

      if (self.registration && self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          // Ignore browsers without navigationPreload support.
        }
      }

      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (shouldNeverIntercept(request, url)) {
    return;
  }

  // Navigations always hit the network first (never cache HTML for dashboards, logins,
  // or dynamic festival routes). Show the branded offline fallback page only if offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const preloadResponse = await event.preloadResponse;
          if (preloadResponse) {
            return preloadResponse;
          }
          return await fetch(request);
        } catch {
          const cachedOffline = await caches.match(OFFLINE_URL);
          if (cachedOffline) {
            return cachedOffline;
          }
          return new Response(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline | FESTIO</title></head><body style="font-family:system-ui,sans-serif;background:#eef2ff;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div><h1 style="margin:0 0 8px">You are currently offline</h1><p style="margin:0;color:#475569">Reconnect to the internet to continue using FESTIO.</p></div></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        }
      })()
    );
    return;
  }

  // Immutable hashed Next.js static chunks (JS, CSS, self-hosted fonts).
  if (isCacheableStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const networkResponse = await fetch(request);
        if (networkResponse.ok && networkResponse.type === 'basic') {
          cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      })
    );
    return;
  }

  // Official brand SVG/PNG icons under /brand/* and /icons/* (stale-while-revalidate).
  if (isCacheableBrandAsset(url.pathname)) {
    event.respondWith(
      caches.open(BRAND_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse.ok && networkResponse.type === 'basic') {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }

        const networkResponse = await networkPromise;
        if (networkResponse) {
          return networkResponse;
        }

        return new Response('', { status: 504, statusText: 'Offline' });
      })
    );
  }
});
