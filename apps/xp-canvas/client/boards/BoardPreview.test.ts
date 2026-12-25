import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RevealOrder } from './BoardPreview'

function row(count: number) {
	const order = new RevealOrder(), start = performance.now(), shown: Record<number, number> = {}
	const cards = Array.from({ length: count }, (_, index) => order.add(index, () => { shown[index] = Math.round(performance.now() - start) }))
	return { cards, shown }
}

describe('the order thumbnails appear in', () => {
	beforeEach(() => { vi.useFakeTimers() })
	afterEach(() => { vi.useRealTimers() })

	it('goes left to right, whatever order they download in', () => {
		const { cards, shown } = row(3)
		for (const index of [2, 0, 1]) cards[index].loaded()
		vi.advanceTimersByTime(1000)
		expect(shown).toEqual({ 0: 0, 1: 60, 2: 120 })
	})
	it('waits for a late one, but not for long', () => {
		const { cards, shown } = row(3)
		cards[1].loaded(); cards[2].loaded()
		vi.advanceTimersByTime(100); cards[0].loaded()
		expect(shown).toEqual({ 0: 100 })
		vi.advanceTimersByTime(1000)
		expect(shown).toEqual({ 0: 100, 1: 160, 2: 220 })
	})
	it('shows a full screen of them without a queue', () => {
		const { cards, shown } = row(30)
		for (const card of cards) card.loaded()
		vi.advanceTimersByTime(240)
		expect(Object.keys(shown)).toHaveLength(30)
	})
	it('shows the end of a long list though the middle never downloads', () => {
		const { cards, shown } = row(200)
		for (const card of cards.slice(190)) card.loaded()
		vi.advanceTimersByTime(240)
		expect(Object.keys(shown).map(Number)).toEqual([190, 191, 192, 193, 194, 195, 196, 197, 198, 199])
	})
	it('shows what the browser already had at once, and stops waiting for what is gone', () => {
		const { cards, shown } = row(3)
		cards[2].shownAtOnce()
		expect(shown).toEqual({ 2: 0 })
		cards[1].loaded(); cards[0].remove()
		expect(shown).toEqual({ 1: 0, 2: 0 })
	})
})
