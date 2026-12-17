import { NextRequest, NextResponse } from 'next/server';
import { getAsciiAnimationForSlug } from '@/utils/gifToAscii';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  try {
    const decodedSlug = decodeURIComponent(slug);
    const ascii = await getAsciiAnimationForSlug(decodedSlug);

    if (!ascii) {
      return NextResponse.json({ ascii: null }, {
        headers: { 'Cache-Control': 'public, max-age=300' },
      });
    }

    return NextResponse.json(
      { ascii },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (error) {
    console.error(`Error generating ASCII for post ${slug}:`, error);
    return NextResponse.json({ error: 'Failed to generate ASCII animation' }, { status: 500 });
  }
}
