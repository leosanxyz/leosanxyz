import { useState } from 'react'
import { computed, isShapeId, isUninitialized, unsafe__withoutCapture, useEditor, type Editor, type TLParentId, type TLShape, type TLShapeId } from 'tldraw'

/** Shapes out of view that may stay mounted, so that going back and forth costs nothing. */
const SPARE = 300
/** tldraw's own value, in `getUnorderedRenderingShapes`. */
const ERASING_OPACITY = 0.32

/**
 * tldraw mounts every shape of the page and hides the ones out of view, so opening a full canvas, and then each point
 * someone draws, costs as much as the whole page. Here the shapes of the `lazy` types are mounted when the view gets near
 * them, and the ones left behind go once they are many and the view is still.
 */
export function mountShapesInView(editor: Editor, lazy: ReadonlySet<string>) {
	const everything = editor.getRenderingShapes.bind(editor)
	const near = computed<ReadonlySet<TLShapeId>>('shapes near the view', (previous) => {
		const view = editor.getViewportPageBounds(), found = editor.getShapeIdsInsideBounds(view.clone().expandBy(Math.max(view.w, view.h) / 2))
		if (isUninitialized(previous)) return found
		// Images stay: mounting one again would restart its animation.
		if (previous.size > found.size + SPARE && editor.getCameraState() === 'idle') return new Set([...found, ...[...previous].filter((id) => editor.store.unsafeGetWithoutCapture(id)?.type === 'image')])
		for (const id of found) if (!previous.has(id)) return new Set([...previous, ...found])
		return previous
	})
	// Depends on which shapes there are and their order, not on what each one looks like.
	const order = computed('drawing order', () => {
		const visit = (parent: TLParentId) => { for (const id of editor.getSortedChildIdsForParent(parent)) visit(id) }
		visit(editor.getCurrentPageId())
		return unsafe__withoutCapture(everything)
	})
	const mounted = computed('mounted shapes', () => {
		const inUse = new Set([...editor.getSelectedShapeIds(), editor.getEditingShapeId()]), erasing = new Set(editor.getErasingShapeIds())
		/** As tldraw does it: a shape takes its parents' opacity, and fades once if it or one of them is being erased. */
		const look = (shape: TLShape): { opacity: number; fading: boolean } => {
			const parent = isShapeId(shape.parentId) ? editor.getShape(shape.parentId) : undefined
			const { opacity, fading } = parent ? look(parent) : { opacity: 1, fading: false }, fades = !fading && erasing.has(shape.id)
			return { opacity: opacity * shape.opacity * (fades ? ERASING_OPACITY : 1), fading: fading || fades }
		}
		return order.get().flatMap((item) => {
			if (lazy.has(item.shape.type) && !near.get().has(item.id) && !inUse.has(item.id)) return []
			const shape = editor.getShape(item.id)
			return shape ? [{ ...item, shape, opacity: look(shape).opacity }] : []
		})
	})
	editor.getRenderingShapes = () => mounted.get()
}

export function useShapesInView(lazy: ReadonlySet<string>) {
	const editor = useEditor()
	// Before the first render of the shapes.
	useState(() => mountShapesInView(editor, lazy))
}
