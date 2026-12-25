import { describe, expect, it } from 'vitest'
import { type Frame, webpAnimation } from './webpAnimation'

const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0))
const long = (value: number) => [value & 255, value >> 8 & 255, value >> 16 & 255, value >>> 24]
const chunk = (name: string, ...data: number[]) => [...text(name), ...long(data.length), ...data, ...data.length % 2 ? [0] : []]
const still = (...chunks: number[][]) => { const body = [...text('WEBP'), ...chunks.flat()]; return new Uint8Array([...text('RIFF'), ...long(body.length), ...body]) }
const frame = (picture: Uint8Array, rest: Partial<Frame> = {}): Frame => ({ picture, x: 0, y: 0, w: 900, h: 675, ms: 40, over: false, ...rest })

describe('webpAnimation', () => {
	it('writes the canvas, the loops and each frame with its place, duration and way of drawing', () => {
		// The header and color profile Chromium adds to a still picture stay out of the animation.
		const first = still(chunk('VP8X', 0, 0, 0, 0), chunk('ICCP', 1, 2, 3), chunk('VP8L', 7, 8, 9)), second = still(chunk('VP8L', 5, 6))
		const bytes = [...new Uint8Array(webpAnimation(900, 675, 0, [frame(first), frame(second, { x: 10, y: 4, w: 300, h: 1, ms: 1000, over: true })])!)]
		const body = [
			...text('WEBP'),
			...chunk('VP8X', 0x12, 0, 0, 0, 899 & 255, 899 >> 8, 0, 674 & 255, 674 >> 8, 0),
			...chunk('ANIM', 0, 0, 0, 0, 0, 0),
			...chunk('ANMF', 0, 0, 0, 0, 0, 0, 899 & 255, 899 >> 8, 0, 674 & 255, 674 >> 8, 0, 40, 0, 0, 2, ...chunk('VP8L', 7, 8, 9)),
			...chunk('ANMF', 5, 0, 0, 2, 0, 0, 299 & 255, 299 >> 8, 0, 0, 0, 0, 1000 & 255, 1000 >> 8, 0, 0, ...chunk('VP8L', 5, 6)),
		]
		expect(bytes).toEqual([...text('RIFF'), ...long(body.length), ...body])
	})
	it('keeps the transparency of a lossy picture', () => {
		const bytes = [...new Uint8Array(webpAnimation(2, 2, 3, [frame(still(chunk('VP8X', 16, 0, 0, 0), chunk('ALPH', 4, 5), chunk('VP8 ', 1, 2)), { w: 2, h: 2 })])!)]
		expect(bytes.slice(30, 44)).toEqual(chunk('ANIM', 0, 0, 0, 0, 3, 0))
		expect(bytes.slice(-20)).toEqual([...chunk('ALPH', 4, 5), ...chunk('VP8 ', 1, 2)])
	})
	it('refuses anything that is not a WebP picture', () => {
		expect(webpAnimation(900, 675, 0, [frame(new Uint8Array(text('\x89PNG\r\n\x1a\n....')))])).toBeNull()
		expect(webpAnimation(900, 675, 0, [])).toBeNull()
	})
})
