/* Service worker: app instalável e funcionando offline com os últimos dados. */
const SHELL = "meus-achados-shell-v2";
const DATA = "meus-achados-data-v1";
const ASSETS = ["./", "./index.html", "./tokens.css", "./app.js", "./style.css", "./manifest.webmanifest", "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;

  // Dados: rede primeiro (para pegar achados novos), cache como reserva.
  // A chave ignora o ?t= do cache-buster para funcionar offline.
  if (url.pathname.endsWith("/data.enc.json")) {
    const key = new Request(`${url.origin}${url.pathname}`);
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA).then((c) => c.put(key, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(key)) || Response.error()),
    );
    return;
  }

  // Arquivos do app: cache primeiro.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((hit) => hit || fetch(event.request).then((res) => {
        const copy = res.clone();
        caches.open(SHELL).then((c) => c.put(event.request, copy)).catch(() => {});
        return res;
      })),
    );
  }
});
