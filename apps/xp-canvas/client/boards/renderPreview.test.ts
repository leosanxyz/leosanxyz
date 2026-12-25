import { Box, type Editor, type TLShapeId } from 'tldraw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderPreview, sliceShapes } from './renderPreview'

const shapes = (...weights: number[]) => weights.map((weight, i) => ({ id: `shape:${i}` as TLShapeId, weight }))
const runs = (slices: string[][]) => slices.map((ids) => ids.map((id) => id.slice(6)).join())

describe('slices of a preview', () => {
	it('keeps the drawing order and a similar cost per slice', () => {
		expect(runs(sliceShapes(shapes(50, 20, 10, 75, 200, 5)))).toEqual(['0,1,2', '3', '4', '5'])
		expect(sliceShapes([])).toEqual([])
	})
	it('never separates a highlighter from what lies under it', () => {
		expect(runs(sliceShapes(shapes(70, 70, 70, 70).map((shape, i) => ({ ...shape, behindAll: i === 2 }))))).toEqual(['0,1,2', '3'])
	})
})

describe('preview of a board', () => {
	const page = new Set<string>(), drawn = vi.fn(), calm = vi.fn(async () => true)
	const toImage = vi.fn(async (_ids: string[], _options: object) => ({ blob: new Blob(['png']) }))
	const editor = {
		toImage, getCurrentPageId: () => 'page:page', getCurrentPageShapeIds: () => page, getCurrentPageBounds: () => new Box(0, 0, 5000, 2000),
		getSortedChildIdsForParent: () => [...page], getShapeAndDescendantIds: (ids: string[]) => new Set(ids), getShape: (id: string) => page.has(id) ? { id, type: 'geo' } : undefined,
	} as unknown as Editor
	const board = (count: number) => { page.clear(); for (let i = 0; i < count; i++) page.add(`shape:${i}`) }

	beforeEach(() => {
		toImage.mockClear(); drawn.mockClear(); calm.mockReset(); calm.mockResolvedValue(true)
		vi.stubGlobal('createImageBitmap', async () => ({ close() {} }))
		vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage: drawn }), toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])) }) })
	})
	afterEach(() => { vi.unstubAllGlobals() })

	it('exports a small board in one piece', async () => {
		board(5)
		await renderPreview(editor, calm)
		expect(toImage.mock.calls[0][1]).toMatchObject({ padding: 24, background: true, pixelRatio: 1 })
		expect([toImage.mock.calls.length, calm.mock.calls.length]).toEqual([1, 0])
	})
	it('draws a big one in slices, with the background only under the first', async () => {
		board(200)
		await renderPreview(editor, calm)
		expect(toImage.mock.calls.map(([ids, options]) => [ids.length, (options as { background: boolean }).background])).toEqual([[80, true], [80, false], [40, false]])
		expect([drawn.mock.calls.length, calm.mock.calls.length]).toEqual([3, 3])
	})
	it('skips what was erased meanwhile and stops when the canvas closes', async () => {
		board(200)
		calm.mockImplementationOnce(async () => { page.delete('shape:3'); return true }).mockResolvedValue(false)
		expect(await renderPreview(editor, calm)).toBeNull()
		expect(toImage.mock.calls.map(([ids]) => ids.length)).toEqual([79])
	})
})
