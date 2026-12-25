export interface Frame {
	/** A still WebP of just this rectangle. */
	picture: Uint8Array
	x: number; y: number; w: number; h: number; ms: number
	/** Drawn over the frame before instead of replacing the rectangle. */
	over: boolean
}

const name = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

/** The picture inside a still WebP and its transparency, without the header and the color profile around them. */
function pictureChunks(webp: Uint8Array) {
	const chunks: number[] = []
	if (name(webp, 0) !== 'RIFF' || name(webp, 8) !== 'WEBP') return chunks
	const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength)
	for (let at = 12; at + 8 <= webp.length;) {
		const size = view.getUint32(at + 4, true), end = at + 8 + size + (size & 1)
		if (['ALPH', 'VP8 ', 'VP8L'].includes(name(webp, at))) for (const byte of webp.subarray(at, end)) chunks.push(byte)
		at = end
	}
	return chunks
}

/** Joins still pictures into one animated WebP (https://developers.google.com/speed/webp/docs/riff_container). `loops` 0 never stops. */
export function webpAnimation(w: number, h: number, loops: number, frames: Frame[]): ArrayBuffer | null {
	const pictures = frames.map(({ picture }) => pictureChunks(picture))
	if (!frames.length || pictures.some((picture) => !picture.length)) return null
	const out = new Uint8Array(12 + 18 + 14 + pictures.reduce((sum, picture) => sum + 24 + picture.length, 0)), view = new DataView(out.buffer)
	let at = 0
	const text = (value: string) => { for (const letter of value) out[at++] = letter.charCodeAt(0) }
	const number = (value: number, bytes: number) => { for (let i = 0; i < bytes; i++) out[at++] = value >>> i * 8 & 255 }
	text('RIFF'); number(out.length - 8, 4); text('WEBP')
	text('VP8X'); number(10, 4); number(0x12, 4); number(w - 1, 3); number(h - 1, 3) // animated, with transparency
	text('ANIM'); number(6, 4); number(0, 4); number(loops, 2)
	for (const [index, { x, y, w, h, ms, over }] of frames.entries()) {
		const picture = pictures[index]
		text('ANMF'); number(16 + picture.length, 4); number(x / 2, 3); number(y / 2, 3); number(w - 1, 3); number(h - 1, 3); number(ms, 3); number(over ? 0 : 2, 1)
		out.set(picture, at); at += picture.length
	}
	return view.buffer
}
