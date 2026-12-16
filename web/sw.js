const CACHE_NAME = "mei-br-v0.11.0";
const PNCP_CACHE_NAME = "mei-br-pncp-runtime";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./styles.css",
  "./theme-init.js",
  "./app.js",
  "./app/dom.js",
  "./app/forms.js",
  "./app/livro-caixa-ui.js",
  "./app/loaders.js",
  "./app/pncp-ui.js",
  "./app/presets.js",
  "./app/render-auditoria.js",
  "./app/render-mei-core.js",
  "./app/render-operacional.js",
  "./app/render-tributario.js",
  "./app/state.js",
  "./engine.js",
  "./engine/conflitos-credito-guia.js",
  "./engine/core.js",
  "./engine/me-estrategia.js",
  "./engine/mei-core.js",
  "./engine/operacional.js",
  "./engine/raio-x.js",
  "./engine/tributario-base.js",
  "./engine/validador-xml.js",
  "./share-state.js",
  "./qrcode.js",
  "./report-tools.js",
  "./livro-caixa.js",
  "./bank-import.js",
  "./xml-sanitizer.js",
  "./xlsx-mini.js",
  "./hub-ux.js",
  "./pncp-radar.js",
  "./webmcp.js",
  "./manifest.webmanifest",
  "./favicon.ico",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-48.png",
  "./data/params.json",
  "./data/anexo_xi.json",
  "./data/cnae_sectors.json",
  "./data/cnae-sectors.js",
];

function isPncpDynamicRequest(url) {
  return url.pathname.includes("/data/pncp/") || url.pathname.endsWith("/pncp-mei.xml");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((assetUrl) =>
            fetch(new Request(assetUrl, { cache: "reload" })).then((res) => {
              if (!res.ok) {
                throw new Error(`Falha ao armazenar no cache offline: ${assetUrl} (${res.status})`);
              }
              return cache.put(assetUrl, res);
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("mei-br-") && k !== CACHE_NAME && k !== PNCP_CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const targetCache = isPncpDynamicRequest(url) ? PNCP_CACHE_NAME : CACHE_NAME;
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(targetCache).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      })
      .catch(() =>
        caches.open(targetCache).then((cache) =>
          cache
            .match(event.request, { ignoreSearch: true })
            .then((cached) => cached || caches.match(event.request, { ignoreSearch: true }))
            .then((cached) => {
              if (cached) return cached;
              if (event.request.mode === "navigate") {
                const scopePath = new URL(self.registration.scope).pathname;
                const relPath = url.pathname.startsWith(scopePath)
                  ? url.pathname.slice(scopePath.length)
                  : "";
                const cleanSlug = relPath.replace(/\/index\.html$/, "").replace(/^\/+|\/+$/g, "");
                if (cleanSlug && !cleanSlug.includes("/")) {
                  return Response.redirect(
                    new URL(`./#${cleanSlug}`, self.registration.scope).href,
                    302,
                  );
                }
                return caches
                  .open(CACHE_NAME)
                  .then((appCache) =>
                    appCache.match("./index.html").then((idx) => idx || appCache.match("./")),
                  )
                  .then((fallback) => fallback || Response.error());
              }
              return Response.error();
            }),
        ),
      ),
  );
});
