import fs from 'fs';
import path from 'path';

/** Un parámetro por post, para generar sus respuestas al compilar. */
export function postSlugs() {
  return fs
    .readdirSync(path.join(process.cwd(), 'content/blog'))
    .filter((filename) => filename.endsWith('.md'))
    .map((filename) => ({ slug: filename.replace(/\.md$/, '') }));
}
