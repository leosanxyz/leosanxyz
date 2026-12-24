import type { Editor } from 'tldraw'
import type { Board } from '../../shared/boards'
import { boardRequest } from './api'

const MIN_SPACING = 10_000, MAX_SPACING = 60_000

/** A preview older than the last edit is stale: someone left before it rendered, or an agent changed the document. */
export const thumbnailIsStale = (board: Pick<Board, 'thumbnailAt' | 'updatedAt'>) => !board.thumbnailAt || board.updatedAt > board.thumbnailAt

/** Render after drawing stops, not on each pointer event. The document is already saved by sync. */
export function installThumbnail(editor: Editor, boardId: string, stale: boolean) {
	let timer = 0, active = true, busy = false, dirty = stale, touched = false, retried = false, lastRender = 0, spacing = MIN_SPACING
	const abort = new AbortController()
	async function render() {
		timer = 0
		if (!active || editor.isDisposed || busy || !dirty) return
		// Finger navigation is handled outside the drawing tool's pointing state.
		if (editor.inputs.getIsPointing() || editor.getCameraState() === 'moving' || editor.getContainer().dataset.fingerNavigating === 'true') { schedule(); return }
		busy = true; dirty = false; touched = false
		try {
			const started = performance.now()
			const ids = [...editor.getCurrentPageShapeIds()]
			let blob: Blob | null
			if (ids.length) {
				const bounds = editor.getCurrentPageBounds()
				const scale = bounds ? Math.min(1, 640 / (bounds.w + 48), 400 / (bounds.h + 48)) : 1
				blob = (await editor.toImage(ids, { format: 'png', scale, pixelRatio: 1, padding: 24, background: true })).blob
			} else {
				const canvas = document.createElement('canvas')
				canvas.width = 640; canvas.height = 400
				const context = canvas.getContext('2d')!
				context.fillStyle = '#fff'; context.fillRect(0, 0, 640, 400)
				blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
			}
			// Rendering a full board blocks drawing for seconds, so its previews come less often.
			const cost = performance.now() - started
			spacing = Math.min(MAX_SPACING, Math.max(MIN_SPACING, 20 * cost))
			// Past this delay tldraw draws the board without its slow images: try once more before saving that.
			if (cost >= editor.options.maxExportDelayMs && !retried) { retried = true; dirty = true }
			else if (blob && active && blob.size <= 512 * 1024) {
				const response = await fetch(`/api/boards/${boardId}/thumbnail`, { method: 'PUT', body: blob, headers: { 'content-type': 'image/png' }, signal: abort.signal })
				if (!response.ok) throw new Error(`Preview upload failed: ${response.status}`)
			}
			lastRender = Date.now()
		} catch (cause) {
			if (!abort.signal.aborted) console.warn('Board preview unavailable', cause)
		} finally { busy = false; if (touched && active) touch(); if (dirty && active) schedule() }
	}
	function schedule() {
		clearTimeout(timer)
		timer = window.setTimeout(() => { void render() }, Math.max(1500, spacing - (Date.now() - lastRender)))
	}
	// The edit date is saved with the first change, so a preview that never renders is known to be stale on the next visit.
	function touch() {
		touched = true
		boardRequest(`boards/${boardId}`, 'PATCH', { touch: true }, abort.signal).catch(() => { /* The preview still renders; only the date is lost. */ })
	}
	const remove = editor.store.listen(() => { dirty = true; if (!touched) touch(); schedule() }, { source: 'user', scope: 'document' })
	if (dirty) schedule()
	return () => { active = false; clearTimeout(timer); abort.abort(); remove() }
}
