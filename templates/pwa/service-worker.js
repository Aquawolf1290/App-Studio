const CACHE_NAME = 'generated-pwa-template-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME));
});

