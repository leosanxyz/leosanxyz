import { createHmac } from 'crypto';

const ORIGINAL_GIF = /^https:\/\/d2w9rnfcy7mm78\.cloudfront\.net\/(\d+\/original_[0-9a-f]+\.gif)(\?.*)?$/;

// Convertir un GIF cuesta segundos de CPU y la ruta es pública. La firma limita la conversión a
// los que entregó /api/arena, sin tener que recordar la lista.
function sign(path: string) {
  const secret = process.env.ARENA_ACCESS_TOKEN;
  if (!secret) return null;
  return createHmac('sha256', secret).update(`arena-gif:${path}`).digest('base64url');
}

export function isSignedGif(path: string, signature: string) {
  return signature === sign(path);
}

/** Are.na no reduce los GIF: los manda en su tamaño original, de varios MB. */
export function toCardSizedGif(url: string) {
  const path = url.match(ORIGINAL_GIF)?.[1];
  const signature = path && sign(path);
  return signature ? `/api/arena/gif/${signature}/${path}` : url;
}
