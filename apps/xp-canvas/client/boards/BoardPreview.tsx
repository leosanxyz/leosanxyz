import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SkeletonBox } from 'skullet/react'
import type { Board } from '../../shared/boards'
import { Icon } from '../components/Icon'
import { stopShimmer } from '../components/shimmer'

const STAGGER_MS = 60
/** As long as the skeletons' own cascade. The ones before may be far from the view, where the browser never downloads them. */
const LONGEST_WAIT_MS = 240

interface Entry { index: number; loadedAt: number | null; shown: boolean; show: () => void }

/** Thumbnails download in any order but appear left to right: each waits, for a moment, for the ones before it. */
export class RevealOrder {
	private entries = new Set<Entry>()
	private lastShownAt = -Infinity
	private timer: ReturnType<typeof setTimeout> | undefined

	add(index: number, show: () => void) {
		const entry: Entry = { index, loadedAt: null, shown: false, show }
		this.entries.add(entry)
		return {
			loaded: () => { entry.loadedAt ??= performance.now(); this.flush() },
			// Already in the browser cache: it shows at once and stops holding back the next ones.
			shownAtOnce: () => { entry.shown = true; show(); this.flush() },
			remove: () => { this.entries.delete(entry); this.flush() },
		}
	}

	private flush() {
		clearTimeout(this.timer)
		const now = performance.now()
		let waiting = false, next = Infinity
		for (const entry of [...this.entries].sort((a, b) => a.index - b.index)) {
			if (entry.shown) continue
			if (entry.loadedAt === null) { waiting = true; continue }
			const showAt = Math.min(waiting ? Infinity : this.lastShownAt + STAGGER_MS, entry.loadedAt + LONGEST_WAIT_MS)
			if (showAt > now) { waiting = true; next = Math.min(next, showAt); continue }
			entry.shown = true
			this.lastShownAt = now
			entry.show()
		}
		if (next < Infinity) this.timer = setTimeout(() => this.flush(), next - now)
	}
}

export function useRevealOrder() {
	return useState(() => new RevealOrder())[0]
}

/** The crossfade in `boards.css`. */
const FADE_MS = 400

/**
 * Card preview. While the thumbnail downloads, the preview keeps a skeleton block; then the image
 * crossfades over it, in card order. An image already complete when it mounts shows at once.
 */
export function BoardPreview({ board, index, order }: { board: Board; index: number; order: RevealOrder }) {
	const image = useRef<HTMLImageElement>(null)
	const preview = useRef<HTMLDivElement>(null)
	const reveal = useRef<ReturnType<RevealOrder['add']>>(null)
	const [shown, setShown] = useState(false)
	// The first render is an empty frame, so a skeleton's reveal fades the whole preview in as one piece.
	// Skullet fades each innermost element on its own: a full preview would appear at once around them, and an
	// image still loading would get two fades whose short one ends first, so the image dipped before settling.
	const [filled, setFilled] = useState(false)
	useLayoutEffect(() => setFilled(true), [])
	const src = board.thumbnailAt ? `/api/boards/${board.id}/thumbnail?v=${board.thumbnailAt}` : null
	useLayoutEffect(() => {
		if (!src || !filled) return
		const entry = order.add(index, () => setShown(true))
		reveal.current = entry
		// Before the first paint, so a cached image never shows its shimmer.
		if (image.current?.complete && image.current.naturalWidth) entry.shownAtOnce()
		return () => { entry.remove(); reveal.current = null }
	}, [order, index, src, filled])
	// The shimmer never ends on its own: it would run behind the image, and after the card is gone, for as long as the page lives.
	useEffect(() => {
		if (!shown) return
		const timer = setTimeout(() => { if (preview.current) stopShimmer(preview.current) }, FADE_MS)
		return () => clearTimeout(timer)
	}, [shown])
	useLayoutEffect(() => {
		const element = preview.current
		return () => { if (element) stopShimmer(element) }
	}, [filled, src])
	if (!filled) return <div className="board-card-preview" />
	if (!src) return <div className="board-card-preview"><Icon name="boards" size={44} /></div>
	return <div ref={preview} className="board-card-preview" data-loading={!shown || undefined}>
		<SkeletonBox className="board-card-placeholder" width="100%" height="100%" radius={0} />
		<img ref={image} src={src} alt="" loading="lazy" decoding="async" draggable={false}
			onLoad={() => reveal.current?.loaded()} onError={() => reveal.current?.loaded()} />
	</div>
}
