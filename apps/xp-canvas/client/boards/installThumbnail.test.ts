import type { Editor } from 'tldraw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installThumbnail, thumbnailIsStale } from './installThumbnail'

let edit = () => {}
let cost = 0
const calls: string[] = []
const toImage = vi.fn(async () => { vi.advanceTimersByTime(cost); return { blob: new Blob(['png']) } })
const editor = {
	isDisposed: false,
	options: { maxExportDelayMs: 5000 },
	inputs: { getIsPointing: () => false },
	getCameraState: () => 'idle',
	getContainer: () => ({ dataset: {} }),
	getCurrentPageShapeIds: () => new Set(['shape:a']),
	getCurrentPageId: () => 'page:page',
	getSortedChildIdsForParent: (id: string) => id === 'page:page' ? ['shape:a'] : [],
	getShapeAndDescendantIds: (ids: string[]) => new Set(ids),
	getShape: (id: string) => ({ id, type: 'draw', props: {} }),
	getCurrentPageBounds: () => ({ w: 100, h: 100 }),
	toImage,
	store: { listen: (listener: () => void) => { edit = listener; return () => { edit = () => {} } } },
} as unknown as Editor
const count = (method: string) => calls.filter((call) => call.startsWith(method)).length

beforeEach(() => {
	vi.useFakeTimers({ now: 1_000_000 })
	calls.length = 0; cost = 0; toImage.mockClear()
	vi.stubGlobal('window', globalThis)
	vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { calls.push(`${init?.method} ${url}`); return Response.json({}) })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('board preview', () => {
	it('is stale when missing or older than the last edit', () => {
		expect(thumbnailIsStale({ thumbnailAt: null, updatedAt: 1 })).toBe(true)
		expect(thumbnailIsStale({ thumbnailAt: 5, updatedAt: 6 })).toBe(true)
		expect(thumbnailIsStale({ thumbnailAt: 6, updatedAt: 6 })).toBe(false)
	})

	it('opening a board with a current preview neither renders it nor marks it as edited', async () => {
		const stop = installThumbnail(editor, 'principal', false)
		await vi.advanceTimersByTimeAsync(60_000)
		expect(toImage).not.toHaveBeenCalled()
		expect(calls).toEqual([])
		stop()
	})

	it('a stale preview renders on open without marking the board as edited', async () => {
		const stop = installThumbnail(editor, 'principal', true)
		await vi.advanceTimersByTimeAsync(60_000)
		expect(toImage).toHaveBeenCalledTimes(1)
		expect([count('PATCH'), count('PUT')]).toEqual([0, 1])
		stop()
	})

	it('saves the edit date with the first change and the preview after a pause', async () => {
		const stop = installThumbnail(editor, 'principal', false)
		edit(); edit(); edit()
		expect([count('PATCH'), count('PUT')]).toEqual([1, 0])
		await vi.advanceTimersByTimeAsync(2000)
		expect([count('PATCH'), count('PUT')]).toEqual([1, 1])
		stop()
	})

	it('spaces previews by what they cost', async () => {
		const stop = installThumbnail(editor, 'principal', false)
		cost = 2000
		edit(); await vi.advanceTimersByTimeAsync(4000)
		expect(toImage).toHaveBeenCalledTimes(1)
		edit(); await vi.advanceTimersByTimeAsync(35_000)
		expect(toImage).toHaveBeenCalledTimes(1)
		await vi.advanceTimersByTimeAsync(6000)
		expect(toImage).toHaveBeenCalledTimes(2)
		stop()
	})

	it('retries once before saving a preview that gave up on slow images', async () => {
		const stop = installThumbnail(editor, 'principal', true)
		cost = 5000
		await vi.advanceTimersByTimeAsync(20_000)
		expect([toImage.mock.calls.length, count('PUT'), count('PATCH')]).toEqual([1, 0, 0])
		await vi.advanceTimersByTimeAsync(50_000)
		expect([toImage.mock.calls.length, count('PUT'), count('PATCH')]).toEqual([2, 1, 0])
		await vi.advanceTimersByTimeAsync(180_000)
		expect(toImage).toHaveBeenCalledTimes(2)
		stop()
	})
})
