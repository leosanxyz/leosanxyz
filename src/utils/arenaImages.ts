"use client";

type ArenaImagesResponse = {
  images?: string[];
};

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const INITIAL_PRELOAD_COUNT = 18;
const IMAGE_DECODE_TIMEOUT_MS = 4500;

let cachedImages: string[] | null = null;
let cachedAt = 0;
let inflightRequest: Promise<string[]> | null = null;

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

async function fetchArenaImagesFromApi() {
  const response = await fetch('/api/arena', { cache: 'no-store' });

  if (!response.ok) {
    throw new Error(`Failed to fetch arena images: ${response.status}`);
  }

  const data: ArenaImagesResponse = await response.json();
  const images = Array.isArray(data.images) ? data.images : [];

  cachedImages = images;
  cachedAt = Date.now();

  return images;
}

export function prefetchArenaImages() {
  void getArenaImages()
    .then((images) => {
      warmAdditionalImages(images, INITIAL_PRELOAD_COUNT);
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

export async function loadReadyArenaImages(targetCount: number): Promise<string[]> {
  const images = await getArenaImages();
  if (images.length === 0) return [];

  const desired = Math.min(targetCount, images.length);
  const ready: string[] = [];

  for (const url of images) {
    if (decodedImages.has(url)) {
      ready.push(url);
      if (ready.length >= desired) break;
    }
  }

  let cursor = 0;
  while (ready.length < desired && cursor < images.length) {
    const remaining = desired - ready.length;
    const batch: string[] = [];
    // Over-fetch slightly so a broken or slow image does not stall the batch
    const batchSize = Math.min(remaining + 3, images.length - cursor);

    while (batch.length < batchSize && cursor < images.length) {
      const candidate = images[cursor++];
      if (!decodedImages.has(candidate) && !failedImages.has(candidate)) {
        batch.push(candidate);
      }
    }

    if (batch.length === 0) break;

    const results = await Promise.all(
      batch.map(async (url) => ({ url, ok: await preloadSingleImage(url) }))
    );

    for (const { url, ok } of results) {
      if (ok && ready.length < desired) {
        ready.push(url);
      }
    }
  }

  // Keep a few reserve images decoded ahead of wall bounces
  warmAdditionalImages(images, 4);

  return ready;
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
