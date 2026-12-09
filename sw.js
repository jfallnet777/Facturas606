// Service worker de Factura 606.
// La app: primero la red (sin caché del navegador) para que cada actualización llegue completa;
// la copia guardada solo se usa si no hay internet.
// Las librerías (LIBRERIAS) y las letras: primero la copia guardada, porque no cambian.
const VERSION = "2026.12.08-10";
const CACHE = "f606-" + VERSION;
const CACHE_LIB = "f606-lib-2"; // no se borra al actualizar la app: así no hay que bajar 12 MB otra vez
// Todos los archivos van sueltos en la misma carpeta; estas son las librerías (lector.js, ARCHIVOS_LIB)
const LIBRERIAS = ["zxing-reader.js", "zxing_reader.wasm", "jsQR.js", "tesseract.min.js", "tesseract-worker.min.js", "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-lstm.wasm.js", "spa.traineddata.gz", "pdf.min.js", "pdf.worker.min.js"];
const ARCHIVOS = ["./", "index.html", "styles.css", "app.js", "catalogos.js", "reglas606.js", "lector.js", "xlsx.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: "reload" }))))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CACHE_LIB).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => { if (e.data === "saltar") self.skipWaiting(); });

function primeroCopia(req) {
  return caches.open(CACHE_LIB).then((c) => c.match(req).then((r) => r || fetch(req).then((res) => {
    if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone());
    return res;
  })));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin && LIBRERIAS.includes(url.pathname.split("/").pop())) return e.respondWith(primeroCopia(req));
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return e.respondWith(primeroCopia(req));
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-store" })
      .then((r) => {
        if (r && r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return r;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
