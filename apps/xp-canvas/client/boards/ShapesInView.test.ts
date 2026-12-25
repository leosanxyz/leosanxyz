import { atom, Box, computed, react, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { describe, expect, it } from 'vitest'
import { mountShapesInView } from './ShapesInView'

/** A row of shapes 100 apart, with the parts of the editor this uses. The view is 1000 wide, so what is within 500 is near. */
function room(count: number, type = (_i: number) => 'draw', lazy = ['draw', 'image']) {
	const id = (i: number) => `shape:${String(i).padStart(4, '0')}` as TLShapeId
	const shape = (i: number, props = {}) => ({ id: id(i), type: type(i), parentId: 'page:page', x: i * 100, opacity: 1, props }) as unknown as TLShape
	const shapes = new Map(Array.from({ length: count }, (_, i) => [id(i), atom(id(i), shape(i))])), ids = atom('ids', [...shapes.keys()]), x = atom('x', 0), camera = atom('camera', 'idle'), selected = atom('selected', [] as TLShapeId[]), erasing = atom('erasing', [] as TLShapeId[])
	const editor = {
		getCurrentPageId: () => 'page:page', getSortedChildIdsForParent: (parent: string) => parent === 'page:page' ? ids.get() : [], getCameraState: () => camera.get(),
		getSelectedShapeIds: () => selected.get(), getEditingShapeId: () => null, getErasingShapeIds: () => erasing.get(),
		getShape: (key: TLShapeId) => shapes.get(key)?.get(), store: { unsafeGetWithoutCapture: (key: TLShapeId) => shapes.get(key)?.__unsafe__getWithoutCapture() },
		getViewportPageBounds: () => new Box(x.get(), 0, 1000, 800), getShapeIdsInsideBounds: (box: Box) => new Set(ids.get().filter((key) => { const at = shapes.get(key)!.get().x; return at >= box.minX && at <= box.maxX })),
	} as unknown as Editor
	const everything = computed('everything', () => ids.get().map((key, i) => ({ id: key, shape: shapes.get(key)!.get(), util: null, index: 100 + i, backgroundIndex: i, opacity: shapes.get(key)!.get().opacity })))
	editor.getRenderingShapes = (() => everything.get()) as unknown as Editor['getRenderingShapes']
	mountShapesInView(editor, new Set(lazy))
	const mounted = () => editor.getRenderingShapes().map((item) => Number(item.id.slice(6)))
	return { editor, mounted, x, camera, ids, selected, erasing, id, set: (i: number, props: object) => shapes.get(id(i))!.set(shape(i, props)) }
}

describe('the shapes in view', () => {
	it('mounts what is near the view, with the order and depth of the whole page', () => {
		const { editor, mounted } = room(100)
		expect(mounted()).toEqual(Array.from({ length: 16 }, (_, i) => i))
		expect(editor.getRenderingShapes()[15]).toMatchObject({ index: 115, backgroundIndex: 15, opacity: 1 })
	})
	it('always mounts the shapes of the class, which react to events', () => {
		expect(room(100, (i) => i === 90 ? 'question' : 'draw').mounted()).toContain(90)
	})
	it('keeps some of what was left behind, and lets go when it is a lot and the view is still', () => {
		const { mounted, x, camera } = room(1000, (i) => i === 3 ? 'image' : 'draw')
		mounted(); x.set(3000); expect(mounted().slice(0, 2)).toEqual([0, 1])
		camera.set('moving')
		for (let at = 3000; at <= 60_000; at += 1000) { x.set(at); mounted() }
		expect(mounted().length).toBeGreaterThan(500)
		camera.set('idle')
		expect(mounted()).toEqual([3, ...Array.from({ length: 21 }, (_, i) => 595 + i)])
	})
	it('updates for a change in a mounted shape and ignores the ones out of view', () => {
		const { editor, set, ids } = room(100)
		let updates = -1
		const stop = react('page', () => { editor.getRenderingShapes(); updates++ })
		set(80, { text: 'lejos' }); expect(updates).toBe(0)
		set(5, { text: 'cerca' }); expect(updates).toBe(1)
		ids.set(ids.get().slice(1)); expect(updates).toBe(2)
		stop()
	})
	it('keeps what is selected, wherever it is, and fades what is being erased', () => {
		const { editor, mounted, selected, erasing, id } = room(100)
		selected.set([id(70)]); erasing.set([id(2)])
		expect(mounted()).toContain(70)
		expect(editor.getRenderingShapes().slice(1, 3).map((item) => item.opacity)).toEqual([1, 0.32])
		selected.set([])
		expect(mounted()).not.toContain(70)
	})
})
