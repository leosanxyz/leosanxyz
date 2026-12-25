import { createUserId, InstancePresenceRecordType, TLINSTANCE_ID, TLPOINTER_ID, type TLPageId, type TLStore } from '@tldraw/tlschema'
import { computed, createTLStore, react } from 'tldraw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWatchingPresence } from './watchingPresence'

describe('the presence of a student who watches', () => {
	afterEach(() => { vi.useRealTimers() })
	/** Counts what goes out while `people` others are connected. */
	function classWith(people: number) {
		vi.useFakeTimers()
		const store = createTLStore() as TLStore & { ensureStoreIsUsable(): void }, presence = createWatchingPresence(), sent: { x: number; hand: unknown }[] = []
		store.ensureStoreIsUsable()
		const user = { id: createUserId('ana'), name: 'Ana', color: '#7555cc' } as Parameters<typeof presence>[1]
		const current = computed('presence', () => presence(store, user))
		const stop = react('send', () => {
			const value = current.get()!, last = sent.at(-1), now = { x: value.cursor!.x, hand: value.meta.handRaised }
			if (last?.x !== now.x || last.hand !== now.hand) sent.push(now)
		})
		const move = (x: number) => store.update(TLPOINTER_ID, (pointer) => ({ ...pointer, x }))
		store.put(Array.from({ length: people }, (_, i) => InstancePresenceRecordType.create({ id: InstancePresenceRecordType.createId(`p${i}`), userId: createUserId(`p${i}`), userName: `Persona ${i}`, currentPageId: 'page:page' as TLPageId })))
		return { store, sent, move, stop }
	}
	it('sends five cursor positions a second in a crowd, always the last one, and a raised hand at once', () => {
		const { store, sent, move, stop } = classWith(10)
		for (let x = 1; x <= 60; x++) { vi.advanceTimersByTime(16); move(x) }
		expect(sent.length).toBeLessThanOrEqual(7)
		store.update(TLINSTANCE_ID, (instance) => ({ ...instance, meta: { handRaised: true } }))
		expect(sent.at(-1)!.hand).toBe(true)
		move(99); vi.advanceTimersByTime(250)
		expect(sent.at(-1)).toEqual({ x: 99, hand: true })
		const count = sent.length
		vi.advanceTimersByTime(5000)
		expect(sent.length).toBe(count)
		stop()
	})
	it('sends every position when few people are connected', () => {
		const { sent, move, stop } = classWith(9)
		for (let x = 1; x <= 60; x++) { vi.advanceTimersByTime(16); move(x) }
		expect(sent.at(-1)!.x).toBe(60)
		expect(sent.length).toBeGreaterThanOrEqual(60)
		stop()
	})
})
