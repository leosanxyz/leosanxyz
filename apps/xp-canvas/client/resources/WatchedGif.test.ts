import type { Editor, TLImageShape } from 'tldraw'
import { describe, expect, it } from 'vitest'
import { isWatchedGif } from './WatchedGif'

const gif = { type: 'image', props: { mimeType: 'image/gif', src: '/api/uploads/animacion-1' } }
const watched = (props: object = {}, { readonly = true, speed = 1, asset = gif as object | null } = {}) => isWatchedGif(
	{ getIsReadonly: () => readonly, user: { getAnimationSpeed: () => speed }, getAsset: () => asset ?? undefined } as unknown as Editor,
	{ props: { assetId: 'asset:1', crop: null, flipX: false, flipY: false, url: '', ...props } } as TLImageShape)

describe('a GIF in a class someone only watches', () => {
	it('skips the work of an editor', () => { expect(watched()).toBe(true) })
	it('treats an animated WebP the same way, and leaves a still one alone', () => {
		const webp = (isAnimated: boolean) => ({ type: 'image', props: { ...gif.props, mimeType: 'image/webp', isAnimated } })
		expect(watched({}, { asset: webp(true) })).toBe(true)
		expect(watched({}, { asset: webp(false) })).toBe(false)
	})
	it('stays with tldraw when it can be edited, must not move, or needs more than the image', () => {
		expect(watched({}, { readonly: false })).toBe(false)
		expect(watched({}, { speed: 0 })).toBe(false)
		for (const props of [{ crop: { topLeft: { x: 0, y: 0 }, bottomRight: { x: .5, y: 1 } } }, { flipX: true }, { flipY: true }, { url: 'https://example.com' }, { assetId: null }]) expect(watched(props)).toBe(false)
		for (const asset of [null, { ...gif, props: { ...gif.props, mimeType: 'image/png' } }, { ...gif, props: { ...gif.props, src: null } }]) expect(watched({}, { asset })).toBe(false)
	})
})
