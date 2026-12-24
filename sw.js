// Mesera Metates — service worker básico (Fase 1)
// Solo guarda la «cáscara» de la app (HTML/CSS/JS/íconos) para que abra
// rápido y se pueda instalar. NUNCA guarda respuestas de Supabase:
// los datos del turno siempre se piden en vivo a la base.
const CACHE = 'mesera-metates-v2';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './config.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Solo mismo origen y solo GET: la cáscara. Todo lo demás (Supabase,
  // CDN) va directo a la red.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const red = fetch(e.request)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copia));
          }
          return res;
        })
        .catch(() => hit);
      // Las páginas (HTML) van primero a la red: un teléfono no debe quedarse con la pantalla vieja. Sin señal, sale la copia.
      const esPagina = e.request.mode === 'navigate' || url.pathname.endsWith('.html');
      return esPagina ? red : (hit || red);
    })
  );
});
