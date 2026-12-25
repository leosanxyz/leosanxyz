import type { Editor, TLImageExportOptions, TLShapeId } from 'tldraw'
import { PREVIEW_PIXEL_RATIO } from './PreviewExport'

const WIDTH = 640, HEIGHT = 400, PADDING = 24
/** Shapes per slice. An image takes about as long as ten others: its first frame is decoded on the page. */
const SLICE = 80, IMAGE = 10

/** Splits shapes, in drawing order, into runs of similar cost. */
export function sliceShapes(shapes: { id: TLShapeId; weight: number; behindAll?: boolean }[]): TLShapeId[][] {
	const slices: TLShapeId[][] = []
	// A highlighter also paints under every other shape, so everything up to the last one goes together.
	const together = shapes.findLastIndex((shape) => shape.behindAll)
	let room = 0
	for (const [i, { id, weight }] of shapes.entries()) {
		if (i > 0 && (i <= together || weight <= room)) slices.at(-1)!.push(id)
		else { slices.push([id]); room = SLICE }
		room -= weight
	}
	return slices
}

/**
 * Draws the board's preview. tldraw exports in a single step that blocks the pencil, so a big board is drawn in slices, one
 * over the other, waiting for `calm` before each. Null when the canvas closed meanwhile; `slowest` is the longest slice.
 */
export async function renderPreview(editor: Editor, calm: () => Promise<boolean>) {
	const bounds = editor.getCurrentPageBounds()
	const scale = bounds ? Math.min(1, WIDTH / (bounds.w + PADDING * 2), HEIGHT / (bounds.h + PADDING * 2)) : 1
	const slices = sliceShapes(editor.getSortedChildIdsForParent(editor.getCurrentPageId()).map((id) => {
		const types = [...editor.getShapeAndDescendantIds([id])].map((inner) => editor.getShape(inner)?.type)
		return { id, weight: types.reduce((sum, type) => sum + (type === 'image' ? IMAGE : 1), 0), behindAll: types.includes('highlight') }
	}))
	let cost = 0, slowest = 0
	const draw = async (ids: TLShapeId[], options: TLImageExportOptions) => {
		const started = performance.now()
		const { blob } = await editor.toImage(ids, { format: 'png', scale, pixelRatio: PREVIEW_PIXEL_RATIO, ...options })
		const spent = performance.now() - started
		cost += spent; slowest = Math.max(slowest, spent)
		return blob
	}
	if (slices.length < 2 || !bounds) return { blob: await draw([...editor.getCurrentPageShapeIds()], { padding: PADDING, background: true }), cost, slowest }

	const frame = bounds.clone().expandBy(PADDING), canvas = document.createElement('canvas'), context = canvas.getContext('2d')!
	canvas.width = Math.floor(frame.w * scale); canvas.height = Math.floor(frame.h * scale)
	for (const [i, slice] of slices.entries()) {
		if (!await calm()) return null
		// Someone may have erased part of the slice during the wait.
		const ids = slice.filter((id) => editor.getShape(id))
		if (!ids.length) continue
		const image = await createImageBitmap(await draw(ids, { padding: 0, bounds: frame, background: i === 0 }))
		context.drawImage(image, 0, 0)
		image.close()
	}
	return { blob: await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')), cost, slowest }
}
