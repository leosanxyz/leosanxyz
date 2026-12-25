"use client";

type ArenaImagesResponse = {
  images?: string[];
};

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const SPARE_LOADS = 3;
const IMAGE_DECODE_TIMEOUT_MS = 20_000;

let cachedImages: string[] | null = null;
let cachedAt = 0;
let inflightRequest: Promise<string[]> | null = null;

// Las tarjetas que muestra el salvapantallas en cada tamaño, más las de repuesto
const preloadCount = () => (window.innerWidth < 768 ? 5 : 15) + SPARE_LOADS;

const decodedImages = new Set<string>();
const failedImages = new Set<string>();
const inflightImageLoads = new Map<string, Promise<boolean>>();
const shownImages = new Set<string>();

// Imágenes listas y sin estrenar que se guardan para los siguientes rebotes
const RESERVE_COUNT = 3;

function hasFreshCache() {
  return cachedImages !== null && Date.now() - cachedAt < CLIENT_CACHE_TTL_MS;
}

function preloadSingleImage(url: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (decodedImages.has(url)) return Promise.resolve(true);
  if (failedImages.has(url)) return Promise.resolve(false);

  const existing = inflightImageLoads.get(url);
  if (existing) return existing;

  const promise = new Promise<boolean>((resolve) => {
    const img = new window.Image();
    img.decoding = 'async';

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      inflightImageLoads.delete(url);
      if (ok) {
        decodedImages.add(url);
      } else {
        failedImages.add(url);
      }
      resolve(ok);
    };

    const timeoutId = window.setTimeout(() => finish(false), IMAGE_DECODE_TIMEOUT_MS);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => finish(true), () => finish(true));
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
  });

  inflightImageLoads.set(url, promise);
  return promise;
}

function warmAdditionalImages(urls: string[], count: number) {
  let scheduled = 0;
  for (const url of urls) {
    if (scheduled >= count) break;
    if (decodedImages.has(url) || failedImages.has(url) || inflightImageLoads.has(url)) {
      continue;
    }
    scheduled += 1;
    void preloadSingleImage(url);
  }
}

// Los GIF llegan en su tamaño original, de varios MB. Fuera de la primera tanda no frenan
// la apertura, y siguen saliendo en la rotación.
function orderImages(urls: string[]) {
  const shuffled = [...urls];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const first = new Set(
    shuffled.filter((url) => !/\.gif(\?|$)/i.test(url)).slice(0, preloadCount())
  );
  return [...first, ...shuffled.filter((url) => !first.has(url))];
}

async function fetchArenaImagesFromApi() {
  const response = await fetch('/api/arena');

  if (!response.ok) {
    throw new Error(`Failed to fetch arena images: ${response.status}`);
  }

  const data: ArenaImagesResponse = await response.json();
  const images = orderImages(Array.isArray(data.images) ? data.images : []);

  if (images.length > 0) {
    cachedImages = images;
    cachedAt = Date.now();
  }

  return images;
}

export function prefetchArenaList() {
  void getArenaImages().catch(() => undefined);
}

export function prefetchArenaImages() {
  void getArenaImages()
    .then((images) => {
      // Pasar varias veces por el enlace no debe pedir otra tanda
      const count = preloadCount();
      warmAdditionalImages(images.slice(0, count), count);
    })
    .catch(() => undefined);
}

export function getCachedArenaImages() {
  return hasFreshCache() ? cachedImages : null;
}

export function getReadyArenaImages(targetCount: number): string[] | null {
  if (!hasFreshCache() || !cachedImages || cachedImages.length === 0) {
    return null;
  }

  const ready = cachedImages.filter((url) => decodedImages.has(url));
  const needed = Math.min(targetCount, cachedImages.length);
  if (ready.length < needed) {
    return null;
  }

  return ready.slice(0, targetCount);
}

/** Entrega cada imagen en cuanto carga, hasta completar `targetCount`. */
export async function loadReadyArenaImages(targetCount: number, onReady: (url: string) => void) {
  const images = await getArenaImages();
  const desired = Math.min(targetCount, images.length);
  const decoded = images.filter((url) => decodedImages.has(url)).slice(0, desired);
  decoded.forEach(onReady);
  let ready = decoded.length;

  // Una conexión que se cortó no debe descartar imágenes para el siguiente intento
  failedImages.clear();
  const pending = images.filter((url) => !decodedImages.has(url));

  if (ready < desired) {
    await new Promise<void>((resolve) => {
      let loading = 0;
      const loadNext = () => {
        const url = pending.shift();
        if (!url) return;
        loading += 1;
        void preloadSingleImage(url).then((ok) => {
          loading -= 1;
          if (ok && ready < desired) {
            ready += 1;
            onReady(url);
          }
          if (!ok && ready < desired) loadNext();
          if (ready >= desired || loading === 0) resolve();
        });
      };
      for (let i = desired - ready + SPARE_LOADS; i > 0; i--) loadNext();
    });
  }

  // Keep a few reserve images decoded ahead of wall bounces
  warmAdditionalImages(images, 4);
}

export function pickNextReadyArenaImage(excludeUrls: Set<string>): string | null {
  const pool = cachedImages ?? [];
  if (pool.length === 0) return null;

  excludeUrls.forEach((url) => shownImages.add(url));
  const readyAvailable = pool.filter(
    (url) => decodedImages.has(url) && !excludeUrls.has(url)
  );
  const unseen = readyAvailable.filter((url) => !shownImages.has(url));

  // Cada rebote estrena una imagen: basta con reponer esa, sin descargar por adelantado toda la lista
  if (unseen.length - 1 + inflightImageLoads.size < RESERVE_COUNT) warmAdditionalImages(pool, 1);

  const candidates = unseen.length > 0 ? unseen : readyAvailable;
  if (candidates.length > 0) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const anyReady = pool.filter((url) => decodedImages.has(url));
  if (anyReady.length > 0) {
    return anyReady[Math.floor(Math.random() * anyReady.length)];
  }

  return null;
}

export async function getArenaImages() {
  if (hasFreshCache()) {
    return cachedImages ?? [];
  }

  if (inflightRequest) {
    return inflightRequest;
  }

  inflightRequest = fetchArenaImagesFromApi().finally(() => {
    inflightRequest = null;
  });

  return inflightRequest;
}
