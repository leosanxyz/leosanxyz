import { NextRequest, NextResponse } from 'next/server';
import { isSignedGif } from '@/utils/arenaGif';

// Las tarjetas del salvapantallas miden 250 px como mucho; el doble cubre pantallas Retina
const MAX_SIZE = 500;
const ONE_YEAR = 'public, max-age=31536000, immutable';

// Holgura sobre el mayor de la lista: 16.4 MB y 118 millones de píxeles sumando sus cuadros
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 150_000_000;

export const maxDuration = 30;

/** Un GIF de Are.na como WebP animado al tamaño en que se ve. Pesa unas ocho veces menos. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ signature: string; id: string; file: string }> }
) {
  const { signature, id, file } = await params;
  if (!/^\d+$/.test(id) || !/^original_[0-9a-f]+\.gif$/.test(file)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const original = `https://d2w9rnfcy7mm78.cloudfront.net/${id}/${file}`;
  const sendOriginal = () =>
    NextResponse.redirect(original, { headers: { 'Cache-Control': 'no-store' } });

  // Un parámetro añadido o esta cabecera esquivan la caché de la CDN y obligarían a convertirlo de
  // nuevo. El salvapantallas nunca los manda.
  const skipsCache = request.nextUrl.search || request.headers.has('authorization');
  if (skipsCache || !isSignedGif(`${id}/${file}`, signature)) return sendOriginal();

  const download = new AbortController();
  try {
    // Next ya instala sharp para sus propias imágenes. Si faltara, se sirve el original.
    const [{ default: sharp }, response] = await Promise.all([
      import('sharp'),
      fetch(original, { signal: download.signal }),
    ]);
    // Su filtro contra robots contesta 202 sin imagen, así que no basta con response.ok
    if (response.status !== 200) throw new Error(`Are.na respondió ${response.status}`);
    const bytes = Number(response.headers.get('content-length'));
    if (!bytes || bytes > MAX_BYTES) throw new Error(`Pesa ${bytes} bytes`);

    const webp = await sharp(await response.arrayBuffer(), { animated: true, limitInputPixels: MAX_PIXELS })
      .resize({ width: MAX_SIZE, height: MAX_SIZE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75, effort: 2 })
      .toBuffer();

    return new NextResponse(new Uint8Array(webp), {
      headers: { 'Content-Type': 'image/webp', 'Cache-Control': ONE_YEAR },
    });
  } catch (error) {
    download.abort();
    console.error(`No se pudo convertir ${original}:`, error);
    return sendOriginal();
  }
}
