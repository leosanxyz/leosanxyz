// Of the animations made for class, those under this size barely lose weight, and whoever uploads them would wait for nothing.
const WORTH_BYTES = 400_000
// A GIF this slow to convert is uploaded as it is.
const LIMIT_MS = 30_000

/**
 * The same animation as a lossless WebP: every pixel and every duration equal, often several times lighter.
 * Gives back the GIF when this browser cannot write one, when it would not be lighter or when anything differs.
 */
export async function lightenGif(gif: File): Promise<File> {
	if (gif.size < WORTH_BYTES || typeof ImageDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') return gif
	const data = await gif.arrayBuffer(), worker = new Worker(new URL('./lightGif.worker.ts', import.meta.url), { type: 'module' })
	try {
		const webp = await new Promise<ArrayBuffer | null>((resolve) => {
			setTimeout(resolve, LIMIT_MS, null)
			worker.onmessage = (event: MessageEvent<ArrayBuffer | null>) => resolve(event.data)
			worker.onerror = () => resolve(null)
			worker.postMessage(data, [data])
		})
		return webp ? new File([webp], gif.name.replace(/\.gif$/i, '') + '.webp', { type: 'image/webp', lastModified: gif.lastModified }) : gif
	} finally { worker.terminate() }
}
