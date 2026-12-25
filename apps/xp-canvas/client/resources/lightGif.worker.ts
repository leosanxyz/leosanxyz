import { type Frame, webpAnimation } from './webpAnimation'

// Chromium writes lossless WebP at quality 1. Others write PNG or lossy WebP, which the last comparison would refuse.
const still = async (canvas: OffscreenCanvas) => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 1 })).arrayBuffer())
const isLossless = (webp: Uint8Array) => new TextDecoder('latin1').decode(webp).includes('VP8L')

/** Two numbers that change when any pixel does. Keeping every frame would take hundreds of megabytes. */
function fingerprint(pixels: Uint32Array) {
	let a = 0x811c9dc5, b = 5381
	for (let i = 0; i < pixels.length; i++) { a = Math.imul(a ^ pixels[i], 0x01000193); b = Math.imul(b, 33) + pixels[i] | 0 }
	return `${a}:${b}`
}

async function open(data: ArrayBuffer, type: string) {
	const decoder = new ImageDecoder({ data, type })
	await Promise.all([decoder.tracks.ready, decoder.completed])
	return { decoder, track: decoder.tracks.selectedTrack! }
}

async function counts(data: ArrayBuffer, type: string) {
	const { decoder, track: { frameCount, repetitionCount } } = await open(data, type)
	decoder.close()
	return { frameCount, repetitionCount }
}

/** Each picture the animation shows and for how long; equal neighbours count as one. */
async function* pictures(data: ArrayBuffer, type: string) {
	const { decoder, track } = await open(data, type)
	let last: { image: ImageData; mark: string; ms: number } | undefined
	for (let frameIndex = 0; frameIndex < track.frameCount; frameIndex++) {
		const { image: frame } = await decoder.decode({ frameIndex }), ms = Math.round((frame.duration ?? 0) / 1000)
		// Straight from the decoder: drawing each frame on a canvas to read it leaves hundreds of megabytes behind in Chromium.
		const image = new ImageData(frame.displayWidth, frame.displayHeight), pixels = new Uint32Array(image.data.buffer)
		await frame.copyTo(image.data, { format: 'RGBA', colorSpace: 'srgb' })
		frame.close()
		// An invisible pixel has no color worth keeping.
		for (let i = 0; i < pixels.length; i++) if (pixels[i] >>> 24 === 0) pixels[i] = 0
		const mark = fingerprint(pixels)
		if (last?.mark === mark) { last.ms += ms; continue }
		if (last) yield last
		last = { image, mark, ms }
	}
	if (last) yield last
	decoder.close()
}

/** The rectangle that changed, whole or with only its new pixels over the frame before: whichever weighs less. */
async function smallest(image: ImageData, previous: Uint32Array | undefined, erases: boolean, place: Omit<Frame, 'picture' | 'over'>): Promise<Frame> {
	const { x: left, y: top, w, h } = place, now = new Uint32Array(image.data.buffer)
	const whole = new OffscreenCanvas(w, h)
	whole.getContext('2d')!.putImageData(image, -left, -top)
	let changes: OffscreenCanvas | undefined
	if (previous && !erases) {
		const pixels = new ImageData(w, h), to = new Uint32Array(pixels.data.buffer)
		for (let y = 0, k = 0; y < h; y++) for (let x = 0, i = (top + y) * image.width + left; x < w; x++, i++, k++) if (now[i] !== previous[i]) to[k] = now[i]
		changes = new OffscreenCanvas(w, h)
		changes.getContext('2d')!.putImageData(pixels, 0, 0)
	}
	const [picture, layer] = await Promise.all([still(whole), changes && still(changes)])
	return layer && layer.length < picture.length ? { ...place, picture: layer, over: true } : { ...place, picture, over: false }
}

async function lighten(gif: ArrayBuffer): Promise<ArrayBuffer | null> {
	const { frameCount, repetitionCount } = await counts(gif, 'image/gif')
	if (frameCount < 2) return null
	const frames: Frame[] = [], shown: string[] = []
	let previous: Uint32Array | undefined, size = { w: 0, h: 0 }
	for await (const { image, mark, ms } of pictures(gif, 'image/gif')) {
		const { width: w, height: h } = image, now = new Uint32Array(image.data.buffer)
		let left = 0, top = 0, right = w, bottom = h, erases = true
		if (previous) {
			left = w; top = h; right = bottom = 0; erases = false
			for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (now[i] !== previous[i]) {
				if (x < left) left = x
				if (x >= right) right = x + 1
				if (y < top) top = y
				bottom = y + 1
				if (now[i] === 0) erases = true
			}
			// A frame can only start on an even pixel.
			left &= ~1; top &= ~1
		}
		size = { w, h }
		const frame = await smallest(image, previous, erases, { x: left, y: top, w: right - left, h: bottom - top, ms })
		if (!frames.length && !isLossless(frame.picture)) return null
		frames.push(frame)
		shown.push(`${mark} ${ms}`)
		previous = now
	}
	const webp = webpAnimation(size.w, size.h, repetitionCount === Infinity ? 0 : repetitionCount + 1, frames)
	if (!webp || webp.byteLength > gif.byteLength * .9) return null
	if ((await counts(webp, 'image/webp')).repetitionCount !== repetitionCount) return null
	let index = 0
	for await (const { mark, ms } of pictures(webp, 'image/webp')) if (shown[index++] !== `${mark} ${ms}`) return null
	return index === shown.length ? webp : null
}

self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
	const webp = await lighten(data).catch(() => null)
	postMessage(webp, { transfer: webp ? [webp] : [] })
}
