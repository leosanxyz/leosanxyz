import { type Frame, webpAnimation } from './webpAnimation'

export interface FarCopyJob { data: ArrayBuffer; type: string; shrink: number }

/** Frames being written at once, while the next ones are read. */
const WRITING = 6

/** The same animation, `shrink` times smaller on each side. */
async function copy({ data, type, shrink }: FarCopyJob): Promise<ArrayBuffer | null> {
	const decoder = new ImageDecoder({ data, type })
	await Promise.all([decoder.tracks.ready, decoder.completed])
	const { frameCount, repetitionCount } = decoder.tracks.selectedTrack!
	if (frameCount < 2) return null
	const frames: Promise<Frame>[] = []
	let context: OffscreenCanvasRenderingContext2D | undefined, before: Uint32Array | undefined
	for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
		const { image } = await decoder.decode({ frameIndex })
		const width = Math.ceil(image.displayWidth / shrink), height = Math.ceil(image.displayHeight / shrink), ms = Math.round((image.duration ?? 0) / 1000)
		// Drawing the frame itself on the canvas leaves hundreds of megabytes behind in Chromium.
		const small = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
		image.close()
		context ??= new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
		context.clearRect(0, 0, width, height)
		context.drawImage(small, 0, 0)
		small.close()
		const pixels = context.getImageData(0, 0, width, height), now = new Uint32Array(pixels.data.buffer)
		const changed = changedArea(now, before, width, height)
		before = now
		if (changed) frames.push(write(pixels, changed, ms))
		else { const last = await frames[frames.length - 1]; last.ms += ms }
		await frames[frames.length - WRITING]
	}
	decoder.close()
	const { width, height } = context!.canvas
	return webpAnimation(width, height, repetitionCount === Infinity ? 0 : repetitionCount + 1, await Promise.all(frames))
}

interface Area { x: number; y: number; w: number; h: number }

/** The smallest rectangle with everything that changed, or null when the picture is the same. */
function changedArea(now: Uint32Array, before: Uint32Array | undefined, w: number, h: number): Area | null {
	if (!before) return { x: 0, y: 0, w, h }
	let left = w, top = h, right = 0, bottom = 0
	for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (now[i] !== before[i]) {
		if (x < left) left = x
		if (x >= right) right = x + 1
		if (y < top) top = y
		bottom = y + 1
	}
	// A frame can only start on an even pixel.
	left &= ~1; top &= ~1
	return right ? { x: left, y: top, w: right - left, h: bottom - top } : null
}

/** Quality 1 is lossless in Chromium: with any less, thin colored lines fade. */
async function write(pixels: ImageData, { x, y, w, h }: Area, ms: number): Promise<Frame> {
	const canvas = new OffscreenCanvas(w, h)
	canvas.getContext('2d', { willReadFrequently: true })!.putImageData(pixels, -x, -y)
	const picture = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 1 })).arrayBuffer())
	return { picture, x, y, w, h, ms, over: false }
}

self.onmessage = async ({ data }: MessageEvent<FarCopyJob>) => {
	const webp = await copy(data).catch(() => null)
	postMessage(webp, { transfer: webp ? [webp] : [] })
}
