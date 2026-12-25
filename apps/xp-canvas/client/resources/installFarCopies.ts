import { computed, react, type Editor, type TLShapeId } from 'tldraw'
import type { FarCopyJob } from './farCopy.worker'

/** Each side of a copy. It is only shown where it has more pixels than the screen gives it, so it never looks blurred. */
const SHRINK = 3
/** Passing by is not worth a copy; staying is. */
const STAY_MS = 2000
/** With fewer on screen the originals cost little. */
const WORTH = 4

/** `width` is the file's; `whole` is what it takes up on the page before any crop. */
interface Animation { id: TLShapeId; src: string; type: string; width: number; whole: number }

/**
 * The browser decodes an animation whole, 25 times a second, even where it is the size of a stamp: with a class in full view
 * that takes several processor cores. Seen from far, each one is painted from a copy with nine times fewer pixels.
 * Copies stay in this page's memory, and only come from files the browser already has.
 */
export function installFarCopies(editor: Editor) {
	if (typeof ImageDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') return () => {}
	const sheet = document.head.appendChild(document.createElement('style'))
	// `null` when a file has no copy: it is not in the cache, does not move or this browser cannot write one.
	const copies = new Map<string, HTMLImageElement | null>()
	const images = editor.store.query.records('shape', () => ({ type: { eq: 'image' } }))
	const animations = computed('animations', () => images.get().flatMap((shape): Animation[] => {
		if (shape.type !== 'image') return []
		const asset = shape.props.assetId && editor.getAsset(shape.props.assetId)
		if (!asset || asset.type !== 'image' || !asset.props.src?.startsWith('/api/uploads/') || !['image/gif', 'image/webp'].includes(asset.props.mimeType ?? '')) return []
		const { crop } = shape.props
		return [{ id: shape.id, src: asset.props.src, type: asset.props.mimeType!, width: asset.props.w, whole: shape.props.w / (crop ? crop.bottomRight.x - crop.topLeft.x : 1) }]
	}))
	function far() {
		// Someone who asked for less motion sees still pictures, which cost nothing.
		if (editor.user.getAnimationSpeed() === 0) return []
		const zoom = editor.getZoomLevel() * devicePixelRatio
		return animations.get().filter(({ src, width, whole }) => whole * zoom <= (copies.get(src)?.naturalWidth ?? width / SHRINK))
	}

	function paint() {
		const rules = far().flatMap(({ id, src }) => {
			const copy = copies.get(src)
			return copy ? [`[data-shape-id="${CSS.escape(id)}"] .tl-image[src="${CSS.escape(src)}"]{content:url("${copy.src}")}`] : []
		}).join('\n')
		// Writing the sheet makes the browser look at every style again.
		if (rules !== sheet.textContent) sheet.textContent = rules
	}

	let disposed = false, working = false, timer = 0, missing = 0
	let worker: Worker | undefined
	function rest() { worker?.terminate(); worker = undefined; working = false }
	async function copyOf({ src, type }: Animation) {
		// Never downloads: a file the browser did not keep is left as it is.
		const response = await fetch(src, { cache: 'only-if-cached', mode: 'same-origin' }).catch(() => null)
		if (!response?.ok) { missing++; return null }
		missing = 0
		const data = await response.arrayBuffer()
		if (disposed) return null
		const writer = worker ??= new Worker(new URL('./farCopy.worker.ts', import.meta.url), { type: 'module' })
		const webp = await new Promise<ArrayBuffer | null>((resolve) => {
			writer.onmessage = (event: MessageEvent<ArrayBuffer | null>) => resolve(event.data)
			writer.onerror = () => resolve(null)
			writer.postMessage({ data, type, shrink: SHRINK } satisfies FarCopyJob, [data])
		})
		if (!webp || disposed) return null
		const image = new Image()
		image.src = URL.createObjectURL(new Blob([webp], { type: 'image/webp' }))
		await image.decode()
		return image
	}
	/** One at a time, and only what is on screen now. */
	async function work() {
		if (working) return
		working = true
		for (;;) {
			const culled = editor.getCulledShapes(), seen = far().filter(({ id }) => !culled.has(id))
			// Three in a row that are not in the cache: this browser is not keeping them.
			const next = missing < 3 && seen.length >= WORTH && !document.hidden && seen.find(({ src }) => !copies.has(src))
			if (!next) break
			const copy = await copyOf(next).catch(() => null)
			if (disposed) { if (copy) URL.revokeObjectURL(copy.src); return }
			copies.set(next.src, copy)
			paint()
		}
		rest()
	}
	const stop = react('far animations', () => {
		editor.getCulledShapes()
		paint()
		clearTimeout(timer)
		timer = window.setTimeout(() => void work(), STAY_MS)
	})
	return () => {
		disposed = true
		stop(); clearTimeout(timer); rest(); sheet.remove()
		for (const copy of copies.values()) if (copy) URL.revokeObjectURL(copy.src)
	}
}
