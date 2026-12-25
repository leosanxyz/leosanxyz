import { NextRequest, NextResponse } from 'next/server';

// Las tarjetas del salvapantallas miden 250 px como mucho; el doble cubre pantallas Retina
const MAX_SIZE = 500;
const ONE_YEAR = 'public, max-age=31536000, immutable';

export const maxDuration = 30;

/** Un GIF de Are.na como WebP animado al tamaño en que se ve. Pesa unas ocho veces menos. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; file: string }> }
) {
  const { id, file } = await params;
  if (!/^\d+$/.test(id) || !/^original_[0-9a-f]+\.gif$/.test(file)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const original = `https://d2w9rnfcy7mm78.cloudfront.net/${id}/${file}`;
  try {
    // Next ya instala sharp para sus propias imágenes. Si faltara, se sirve el original.
    const [{ default: sharp }, response] = await Promise.all([import('sharp'), fetch(original)]);
    // Su filtro contra robots contesta 202 sin imagen, así que no basta con response.ok
    if (response.status !== 200) throw new Error(`Are.na respondió ${response.status}`);

    const webp = await sharp(await response.arrayBuffer(), { animated: true, limitInputPixels: 1e9 })
      .resize({ width: MAX_SIZE, height: MAX_SIZE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75, effort: 2 })
      .toBuffer();

    return new NextResponse(new Uint8Array(webp), {
      headers: { 'Content-Type': 'image/webp', 'Cache-Control': ONE_YEAR },
    });
  } catch (error) {
    console.error(`No se pudo convertir ${original}:`, error);
    return NextResponse.redirect(original, { headers: { 'Cache-Control': 'no-store' } });
  }
}
