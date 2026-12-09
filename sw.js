const CACHE_VERSION = "catalogo-eldorado-v4-optimized";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const IMAGE_CACHE = `${CACHE_VERSION}-images`;
const DATA_CACHE = `${CACHE_VERSION}-data`;
const EXTERNAL_CACHE = `${CACHE_VERSION}-external`;
const APP_VERSION = "20261209-ordenacao-imagens2";
const CSS_VERSION = "20261209-ordenacao-imagens2";

const CORE_ASSETS = [
  "./",
  "./index.html",
  `./style.css?v=${CSS_VERSION}`,
  `./script.js?v=${APP_VERSION}`,
  "./manifest.json",
  "./Logos/Favicon.png",
  "./Logos/Eldorado.png",
  "./Logos/Produtos-ternura.png",
  "./Logos/SoFruta.png"
];

const MAX_IMAGE_CACHE_ITEMS = 700;
// Mantém o cache existente; apenas registra quando cada imagem foi validada.
const IMAGE_META_CACHE = `${CACHE_VERSION}-image-meta-v1`;
const PRODUCT_IMAGE_TTL = 24 * 60 * 60 * 1000;
const LOGO_IMAGE_TTL = 7 * PRODUCT_IMAGE_TTL;
const imageRequests = new Map();

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => cache.addAll(CORE_ASSETS))
      .catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  const permitidos = new Set([STATIC_CACHE, IMAGE_CACHE, DATA_CACHE, EXTERNAL_CACHE, IMAGE_META_CACHE]);

  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.map(key => !key.startsWith("catalogo-eldorado-") || permitidos.has(key) ? null : caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // HTML: rede primeiro para receber deploys novos.
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, STATIC_CACHE, "./index.html"));
    return;
  }

  // Planilha: atualiza online e usa cache se estiver offline.
  if (url.origin === self.location.origin && url.pathname.endsWith("/Produtos.xlsx")) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  // Inventário da publicação: atualizado em rede, com fallback offline.
  if (url.origin === self.location.origin && url.pathname.endsWith("/indice-imagens.json")) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  // Imagens e logos: cache-first para reduzir solicitações de CDN.
  if (
    url.origin === self.location.origin &&
    (
      request.destination === "image" ||
      url.pathname.includes("/Imagens/") ||
      url.pathname.includes("/Logos/")
    )
  ) {
    event.respondWith(imageWithExpiry(request, url.pathname.includes("/Logos/") ? LOGO_IMAGE_TTL : PRODUCT_IMAGE_TTL));
    return;
  }

  // CSS, JS e manifest locais: cache-first.
  if (
    url.origin === self.location.origin &&
    (
      request.destination === "style" ||
      request.destination === "script" ||
      url.pathname.endsWith("/manifest.json") ||
      url.pathname.endsWith(".css") ||
      url.pathname.endsWith(".js")
    )
  ) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  // Bibliotecas externas ficam em cache após a primeira carga.
  if (url.origin !== self.location.origin) {
    event.respondWith(cacheFirst(request, EXTERNAL_CACHE));
    return;
  }

  event.respondWith(cacheFirst(request, STATIC_CACHE));
});

// Imagens antigas sem data são revalidadas somente quando solicitadas.
// Imagens dentro do prazo são servidas localmente; offline usa a última versão.
function imageWithExpiry(request, ttl) {
  const key = request.url;
  if (!imageRequests.has(key)) {
    const pending = refreshImageIfNeeded(request, ttl)
      .finally(() => imageRequests.delete(key));
    imageRequests.set(key, pending);
  }
  return imageRequests.get(key).then(response => response.clone());
}

async function refreshImageIfNeeded(request, ttl) {
  const cache = await caches.open(IMAGE_CACHE);
  const meta = await caches.open(IMAGE_META_CACHE);
  const cached = await cache.match(request);
  const stamp = await meta.match(request);
  const checkedAt = stamp ? Number(await stamp.text()) : 0;
  if (cached && checkedAt > 0 && Date.now() - checkedAt < ttl) return cached;

  try {
    // Revalida o cache HTTP também, sem mudar o nome da imagem.
    const response = await fetch(request, { cache: "reload" });
    if (response.ok && (response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) {
      try {
        await cache.put(request, response.clone());
        await meta.put(request, new Response(String(Date.now())));
        await limitarCache(IMAGE_CACHE, MAX_IMAGE_CACHE_ITEMS);
      } catch (erroCache) {
        console.warn("Não foi possível salvar a imagem em cache", erroCache);
      }
      return response;
    }
    return cached || response;
  } catch {
    return cached || Response.error();
  }
}

async function cacheFirst(request, cacheName, limitarImagens = false) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) return cached;

  try {
    const response = await fetch(request);

    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone()).catch(() => null);

      if (limitarImagens) {
        limitarCache(cacheName, MAX_IMAGE_CACHE_ITEMS).catch(() => null);
      }
    }

    return response;
  } catch {
    return cached || Response.error();
  }
}

async function networkFirst(request, cacheName, fallbackUrl = null) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);

    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone()).catch(() => null);
    }

    if (response.status >= 500 || response.status === 429) {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (fallbackUrl) {
        const fallback = await cache.match(fallbackUrl) || await caches.match(fallbackUrl);
        if (fallback) return fallback;
      }
    }
    return response;
  } catch {
    const cached = await cache.match(request);

    if (cached) return cached;

    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl) || await caches.match(fallbackUrl);
      if (fallback) return fallback;
    }

    return Response.error();
  }
}

async function limitarCache(cacheName, limite) {
  const cache = await caches.open(cacheName);
  const chaves = await cache.keys();

  if (chaves.length <= limite) return;

  const excedente = chaves.length - limite;
  const removidas = chaves.slice(0, excedente);
  await Promise.all(removidas.map(chave => cache.delete(chave)));
  if (cacheName === IMAGE_CACHE) {
    const meta = await caches.open(IMAGE_META_CACHE);
    await Promise.all(removidas.map(chave => meta.delete(chave)));
  }
}
