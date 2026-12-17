import { GifReader } from 'omggif';
import fs from 'fs';
import path from 'path';
import type { AsciiAnimationData, AsciiFrameData } from './asciiTypes';

const TARGET_COLS = 76;
const CHAR_ASPECT_RATIO = 0.56; // cellW / cellH for monospace rendering
const MAX_OUTPUT_FRAMES = 140;
const PALETTE_SIZE = 64;
const MAX_CACHE_ENTRIES = 8;

interface CacheEntry {
  mtimeMs: number;
  data: AsciiAnimationData;
  lastAccess: number;
}

const asciiCache = new Map<string, CacheEntry>();

function resolveSafePath(dir: string, filename: string): string | null {
  const baseDir = path.resolve(dir);
  const fullPath = path.resolve(baseDir, filename);
  if (!fullPath.startsWith(baseDir + path.sep)) return null;
  return fullPath;
}

interface RawSampledFrame {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  luma: Float32Array;
}

/**
 * Sample a full composited RGBA canvas into a (cols x rows) grid using
 * box-area averaging to prevent aliasing and flicker.
 */
function sampleCanvasToGrid(
  canvas: Uint8Array,
  width: number,
  height: number,
  cols: number,
  rows: number
): RawSampledFrame {
  const count = cols * rows;
  const outR = new Float32Array(count);
  const outG = new Float32Array(count);
  const outB = new Float32Array(count);
  const outLuma = new Float32Array(count);

  const cellW = width / cols;
  const cellH = height / rows;

  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor(row * cellH);
    const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((row + 1) * cellH)));

    for (let col = 0; col < cols; col++) {
      const x0 = Math.floor(col * cellW);
      const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((col + 1) * cellW)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let pixels = 0;

      for (let y = y0; y < y1; y++) {
        let idx = (y * width + x0) * 4;
        for (let x = x0; x < x1; x++) {
          const alpha = canvas[idx + 3];
          if (alpha > 0) {
            sumR += canvas[idx];
            sumG += canvas[idx + 1];
            sumB += canvas[idx + 2];
            pixels++;
          }
          idx += 4;
        }
      }

      const cellIdx = row * cols + col;
      if (pixels > 0) {
        const r = sumR / pixels;
        const g = sumG / pixels;
        const b = sumB / pixels;
        outR[cellIdx] = r;
        outG[cellIdx] = g;
        outB[cellIdx] = b;
        outLuma[cellIdx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      } else {
        outR[cellIdx] = 248;
        outG[cellIdx] = 250;
        outB[cellIdx] = 252;
        outLuma[cellIdx] = 249;
      }
    }
  }

  return { r: outR, g: outG, b: outB, luma: outLuma };
}

/**
 * Median-cut color quantization over sampled cells to produce a compact
 * per-GIF palette tailored to the actual colors in the animation.
 */
function buildMedianCutPalette(
  frames: RawSampledFrame[],
  maxColors: number
): [number, number, number][] {
  // Collect a representative subsample of RGB points across frames
  const points: [number, number, number][] = [];
  const frameStride = Math.max(1, Math.floor(frames.length / 16));
  const cellStride = Math.max(1, Math.floor((frames[0]?.r.length ?? 1) / 512));

  for (let f = 0; f < frames.length; f += frameStride) {
    const frame = frames[f];
    for (let i = 0; i < frame.r.length; i += cellStride) {
      points.push([frame.r[i], frame.g[i], frame.b[i]]);
    }
  }

  if (points.length === 0) return [[128, 128, 128]];

  type Bucket = [number, number, number][];
  const buckets: Bucket[] = [points];

  while (buckets.length < maxColors) {
    // Pick the bucket with the widest color channel range (and > 1 points)
    let bestIdx = -1;
    let bestRange = -1;
    let bestChannel = 0;

    for (let b = 0; b < buckets.length; b++) {
      const bucket = buckets[b];
      if (bucket.length < 2) continue;

      let minR = 255, maxR = 0;
      let minG = 255, maxG = 0;
      let minB = 255, maxB = 0;

      for (let i = 0; i < bucket.length; i++) {
        const p = bucket[i];
        if (p[0] < minR) minR = p[0];
        if (p[0] > maxR) maxR = p[0];
        if (p[1] < minG) minG = p[1];
        if (p[1] > maxG) maxG = p[1];
        if (p[2] < minB) minB = p[2];
        if (p[2] > maxB) maxB = p[2];
      }

      const rRange = maxR - minR;
      const gRange = maxG - minG;
      const bRange = maxB - minB;
      const range = Math.max(rRange, gRange, bRange);

      if (range > bestRange) {
        bestRange = range;
        bestIdx = b;
        bestChannel = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
      }
    }

    if (bestIdx === -1 || bestRange <= 1) break;

    const bucket = buckets[bestIdx];
    bucket.sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = bucket.length >> 1;
    buckets.splice(bestIdx, 1, bucket.slice(0, mid), bucket.slice(mid));
  }

  return buckets.map((bucket) => {
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < bucket.length; i++) {
      r += bucket[i][0];
      g += bucket[i][1];
      b += bucket[i][2];
    }
    const n = bucket.length;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

function nearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  palette: [number, number, number][]
): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const dr = r - palette[i][0];
    const dg = g - palette[i][1];
    const db = b - palette[i][2];
    // Perceptually weighted squared RGB distance
    const dist = dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Compute stable 2nd..98th luminance percentiles across the entire GIF so
 * every GIF stretches cleanly across the full tonal range without flickering.
 */
function computeGlobalLumaRange(frames: RawSampledFrame[]): [number, number] {
  const hist = new Uint32Array(256);
  let total = 0;

  for (const frame of frames) {
    for (let i = 0; i < frame.luma.length; i++) {
      const bin = Math.max(0, Math.min(255, Math.round(frame.luma[i])));
      hist[bin]++;
      total++;
    }
  }

  if (total === 0) return [0, 255];

  const lowTarget = total * 0.02;
  const highTarget = total * 0.98;
  let acc = 0;
  let low = 0;
  let high = 255;

  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowTarget) {
      low = i;
      break;
    }
  }

  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highTarget) {
      high = i;
      break;
    }
  }

  // Keep a sensible minimum span so very flat frames don't amplify noise
  if (high - low < 48) {
    const mid = (low + high) / 2;
    low = Math.max(0, mid - 24);
    high = Math.min(255, mid + 24);
  }

  return [low, high];
}

function encodeGifToAscii(gifBuffer: Buffer): AsciiAnimationData | null {
  const reader = new GifReader(new Uint8Array(gifBuffer));
  const width = reader.width;
  const height = reader.height;
  const totalFrames = reader.numFrames();
  if (totalFrames <= 0 || width <= 0 || height <= 0) return null;

  const cols = TARGET_COLS;
  const rows = Math.max(16, Math.round((cols / (width / height)) * CHAR_ASPECT_RATIO));

  // Decide which frame indices to emit (always composite all frames sequentially)
  const outputCount = Math.min(totalFrames, MAX_OUTPUT_FRAMES);
  const keepIndices = new Set<number>();
  if (outputCount === totalFrames) {
    for (let i = 0; i < totalFrames; i++) keepIndices.add(i);
  } else {
    const step = totalFrames / outputCount;
    for (let i = 0; i < outputCount; i++) {
      keepIndices.add(Math.min(totalFrames - 1, Math.floor(i * step)));
    }
  }

  // Persistent RGBA canvas for accurate GIF89a delta/disposal compositing
  const canvas = new Uint8Array(width * height * 4);
  let previousSnapshot: Uint8Array | null = null;
  const rawFrames: RawSampledFrame[] = [];
  let totalDurationMs = 0;

  for (let i = 0; i < totalFrames; i++) {
    const info = reader.frameInfo(i);
    const delayMs = info.delay <= 1 ? 100 : info.delay * 10;
    totalDurationMs += delayMs;

    if (info.disposal === 3) {
      previousSnapshot = new Uint8Array(canvas);
    }

    reader.decodeAndBlitFrameRGBA(i, canvas);

    if (keepIndices.has(i)) {
      rawFrames.push(sampleCanvasToGrid(canvas, width, height, cols, rows));
    }

    // Apply GIF frame disposal after capturing the composited frame
    if (info.disposal === 2) {
      for (let y = info.y; y < info.y + info.height; y++) {
        const rowStart = (y * width + info.x) * 4;
        canvas.fill(0, rowStart, rowStart + info.width * 4);
      }
    } else if (info.disposal === 3 && previousSnapshot) {
      canvas.set(previousSnapshot);
      previousSnapshot = null;
    }
  }

  if (rawFrames.length === 0) return null;

  const palette = buildMedianCutPalette(rawFrames, PALETTE_SIZE);
  const [lumaLow, lumaHigh] = computeGlobalLumaRange(rawFrames);
  const lumaSpan = Math.max(1, lumaHigh - lumaLow);

  const cellCount = cols * rows;
  const encodedFrames: AsciiFrameData[] = rawFrames.map((frame) => {
    const lumaBytes = new Uint8Array(cellCount);
    const colorBytes = new Uint8Array(cellCount);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const idx = row * cols + col;
        const center = frame.luma[idx];

        // Mild local unsharp mask to keep silhouettes, lashes, and edges crisp in ASCII
        const left = col > 0 ? frame.luma[idx - 1] : center;
        const right = col < cols - 1 ? frame.luma[idx + 1] : center;
        const up = row > 0 ? frame.luma[idx - cols] : center;
        const down = row < rows - 1 ? frame.luma[idx + cols] : center;
        const neighborAvg = (left + right + up + down) * 0.25;
        const sharpened = center + (center - neighborAvg) * 0.35;

        const normalized = Math.max(0, Math.min(1, (sharpened - lumaLow) / lumaSpan));
        lumaBytes[idx] = Math.round(normalized * 255);
        colorBytes[idx] = nearestPaletteIndex(
          frame.r[idx],
          frame.g[idx],
          frame.b[idx],
          palette
        );
      }
    }

    return {
      luma: Buffer.from(lumaBytes).toString('base64'),
      color: Buffer.from(colorBytes).toString('base64'),
    };
  });

  const frameDelay = Math.max(30, Math.round(totalDurationMs / encodedFrames.length));

  return {
    cols,
    rows,
    frameDelay,
    palette,
    frames: encodedFrames,
  };
}

export function hasGifForSlug(slug: string): boolean {
  const gifPath = resolveSafePath(path.join(process.cwd(), 'content/gifs'), `${slug}.gif`);
  return gifPath !== null && fs.existsSync(gifPath);
}

export async function getAsciiAnimationForSlug(
  slug: string
): Promise<AsciiAnimationData | null> {
  const gifPath = resolveSafePath(path.join(process.cwd(), 'content/gifs'), `${slug}.gif`);
  if (!gifPath || !fs.existsSync(gifPath)) {
    return null;
  }

  try {
    const stat = fs.statSync(gifPath);
    const cached = asciiCache.get(slug);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      cached.lastAccess = Date.now();
      return cached.data;
    }

    const gifBuffer = fs.readFileSync(gifPath);
    const data = encodeGifToAscii(gifBuffer);
    if (!data) return null;

    if (asciiCache.size >= MAX_CACHE_ENTRIES) {
      let oldestKey = '';
      let oldestTime = Infinity;
      for (const [k, v] of asciiCache.entries()) {
        if (v.lastAccess < oldestTime) {
          oldestTime = v.lastAccess;
          oldestKey = k;
        }
      }
      if (oldestKey) asciiCache.delete(oldestKey);
    }

    asciiCache.set(slug, { mtimeMs: stat.mtimeMs, data, lastAccess: Date.now() });
    return data;
  } catch (error) {
    console.error(`Error converting GIF to ASCII for "${slug}":`, error);
    return null;
  }
}
