import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';

// Los posts solo cambian al publicar: la respuesta se genera al compilar y sale de la CDN.
export const dynamic = 'force-static';

export async function GET() {
  try {
    const postsDirectory = path.join(process.cwd(), 'content/blog');

    if (!fs.existsSync(postsDirectory)) {
      fs.mkdirSync(postsDirectory, { recursive: true });
      return NextResponse.json({ posts: [] });
    }

    const filenames = fs.readdirSync(postsDirectory);

    const posts = filenames
      .filter(filename => filename.endsWith('.md'))
      .map(filename => {
        const slug = filename.replace(/\.md$/, '');
        const fallbackTitle = slug.replace(/-/g, ' ');
        try {
          const raw = fs.readFileSync(path.join(postsDirectory, filename), 'utf-8');
          const { data } = matter(raw);
          const title = typeof data.title === 'string' && data.title.trim()
            ? data.title.trim()
            : fallbackTitle;
          return { slug, title };
        } catch {
          return { slug, title: fallbackTitle };
        }
      });

    return NextResponse.json({ posts });

  } catch (error) {
    console.error("Error reading blog posts:", error);
    return NextResponse.json({ error: 'Failed to load posts' }, { status: 500 });
  }
}
