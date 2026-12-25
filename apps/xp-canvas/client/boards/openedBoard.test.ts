import { afterEach, describe, expect, it, vi } from 'vitest'
import { openedBoardId, requestBoard, requestEarly } from './openedBoard'

afterEach(() => { vi.unstubAllGlobals() })
const answers = (...responses: Response[]) => { const fetch = vi.fn(async (_path: string) => responses.shift()!); vi.stubGlobal('fetch', fetch); return fetch }
const signal = new AbortController().signal

describe('the canvas a page is opened on', () => {
	it('reads the canvas from its address only', () => {
		expect(openedBoardId('/board/principal')).toBe('principal')
		expect(openedBoardId('/board/principal/')).toBe('principal')
		for (const path of ['/', '/board/', '/board/a b', '/board/principal/otro', '/tienda']) expect(openedBoardId(path)).toBeNull()
	})
	it('uses the early answer once, then asks again on each visit', async () => {
		const fetch = answers(Response.json({ id: 'principal', name: 'Uno' }), Response.json({ id: 'principal', name: 'Dos' }))
		requestEarly('principal')
		expect((await requestBoard('principal', signal)).name).toBe('Uno')
		expect(fetch).toHaveBeenCalledTimes(1)
		expect((await requestBoard('principal', signal)).name).toBe('Dos')
	})
	it('asks again when the early request came before signing in, and never answers for another canvas', async () => {
		answers(Response.json({ error: 'Inicia sesión para continuar.' }, { status: 401 }), Response.json({ id: 'principal', name: 'Uno' }), Response.json({ id: 'principal' }), Response.json({ id: 'otro', name: 'Otro' }))
		requestEarly('principal')
		expect((await requestBoard('principal', signal)).name).toBe('Uno')
		requestEarly('principal')
		expect((await requestBoard('otro', signal)).name).toBe('Otro')
	})
})
