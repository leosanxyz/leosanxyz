import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { hasGifForSlug } from '@/utils/gifToAscii';
import { postSlugs } from '@/utils/postSlugs';

// Los posts solo cambian al publicar: la respuesta se genera al compilar y sale de la CDN.
export const dynamic = 'force-static';
export const generateStaticParams = postSlugs;

function normalizeDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && value.trim()) {
    const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : value.trim();
  }
  return null;
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string' && value.trim()) {
    return [value.trim()];
  }
  return [];
}

function resolvePostPath(slug: string): string | null {
  const postsDirectory = path.resolve(process.cwd(), 'content/blog');
  const filePath = path.resolve(postsDirectory, `${slug}.md`);
  if (!filePath.startsWith(postsDirectory + path.sep)) return null;
  return filePath;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  try {
    const decodedSlug = decodeURIComponent(slug);
    const filePath = resolvePostPath(decodedSlug);

    if (!filePath || !fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const parsed = matter(fileContent);
    const bodyContent = parsed.content.trimStart();
    const meta = {
      title:
        typeof parsed.data.title === 'string' && parsed.data.title.trim()
          ? parsed.data.title.trim()
          : decodedSlug.replace(/-/g, ' '),
      date: normalizeDate(parsed.data.date),
      types: normalizeStringList(parsed.data.type ?? parsed.data.tags),
    };

    return NextResponse.json({
      content: bodyContent,
      meta,
      hasGif: hasGifForSlug(decodedSlug),
    });
  } catch (error) {
    console.error(`Error reading post ${slug}:`, error);
    return NextResponse.json({ error: 'Failed to load post content' }, { status: 500 });
  }
}
