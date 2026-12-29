/*
 * D-46 · trabajador de la plataforma instalable.
 *
 * Guarda en el equipo lo mínimo: la página «sin conexión» y su icono. Nunca guarda respuestas
 * de la API ni páginas con datos: todo lo demás va siempre a la red, y solo si la red falla al
 * abrir una página se muestra la página sin conexión.
 *
 * Una versión nueva se activa al instalarse (skipWaiting) y toma el control de las pestañas
 * abiertas (clients.claim); al activarse borra las cachés de versiones anteriores. Como no se
 * guarda código de la aplicación, una versión vieja no puede quedarse atascada sirviendo nada.
 */
const VERSION = "ninjatech-v1";
const SIN_CONEXION = "/sin-conexion.html";
const GUARDAR = [SIN_CONEXION, "/icons/icono-192.png"];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(GUARDAR)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nombres) => Promise.all(nombres.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const peticion = evento.request;
  // Solo se interviene al abrir una página. La API, los datos y los archivos van a la red sin tocarse.
  if (peticion.method !== "GET" || peticion.mode !== "navigate") return;
  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  evento.respondWith(
    fetch(peticion).catch(() => caches.open(VERSION).then((cache) => cache.match(SIN_CONEXION))),
  );
});
