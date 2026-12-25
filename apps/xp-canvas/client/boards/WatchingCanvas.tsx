import { useState } from 'react'
import { computed, DefaultCanvas, isShapeId, isUninitialized, unsafe__withoutCapture, useEditor, type Editor, type TLCanvasComponentProps, type TLParentId, type TLShape, type TLShapeId } from 'tldraw'

/** Shapes that only draw themselves. The class's own shapes react to events, so they are always mounted. */
const PASSIVE = new Set(['draw', 'highlight', 'geo', 'text', 'arrow', 'line', 'note', 'image', 'frame', 'group'])

/** Shapes out of view that may stay mounted, so that going back and forth costs nothing. */
const SPARE = 300

/**
 * tldraw mounts every shape of the page and hides the ones out of view, so opening a full canvas, and then each point the
 * teacher draws, costs as much as the whole page. Here a shape is mounted when the view gets near it, and the ones left
 * behind go once they are many and the view is still. Only for someone who watches: it leaves out what tldraw fades while erasing.
 */
export function mountShapesInView(editor: Editor) {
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
	const opacityOf = (shape: TLShape): number => {
		const parent = isShapeId(shape.parentId) ? editor.getShape(shape.parentId) : undefined
		return shape.opacity * (parent ? opacityOf(parent) : 1)
	}
	const mounted = computed('mounted shapes', () => order.get().flatMap((item) => {
		if (!near.get().has(item.id) && PASSIVE.has(item.shape.type)) return []
		const shape = editor.getShape(item.id)
		return shape ? [{ ...item, shape, opacity: opacityOf(shape) }] : []
	}))
	editor.getRenderingShapes = () => mounted.get()
}

export function WatchingCanvas(props: TLCanvasComponentProps) {
	const editor = useEditor()
	// Before the first render of the shapes.
	useState(() => mountShapesInView(editor))
	return <DefaultCanvas {...props} />
}
