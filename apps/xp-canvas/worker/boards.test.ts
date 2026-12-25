import type { IRequest } from 'itty-router'
import { describe, expect, it } from 'vitest'
import { folderDescendants } from '../shared/boards'
import type { CanvasEnv } from './access'
import { handleThumbnail, patchAffectsAccess } from './boards'

describe('folder nesting', () => {
	it('includes nested folders, but not siblings', () => {
		const folders = [
			{ id: 'a', name: 'A', parentId: null },
			{ id: 'b', name: 'B', parentId: 'a' },
			{ id: 'c', name: 'C', parentId: 'b' },
			{ id: 'd', name: 'D', parentId: null },
		]
		expect([...folderDescendants(folders, 'a')]).toEqual(['a', 'b', 'c'])
	})
	it('terminates even if old data contains a cycle', () => {
		expect([...folderDescendants([{ id: 'a', name: 'A', parentId: 'b' }, { id: 'b', name: 'B', parentId: 'a' }], 'a')]).toEqual(['a', 'b'])
	})
})

describe('board patches', () => {
	it('revalidates sockets only when access can change', () => {
		expect(patchAffectsAccess('{"touch":true}')).toBe(false)
		expect(patchAffectsAccess('{"name":"Clase"}')).toBe(false)
		expect(patchAffectsAccess('{"trashed":true}')).toBe(true)
		expect(patchAffectsAccess('no json')).toBe(true)
	})
})

describe('board previews', () => {
	it('sends an unchanged preview once and asks again before each use', async () => {
		const image = () => ({ body: new Response('png').body, httpEtag: '"v1"', httpMetadata: { contentType: 'image/png' } })
		const env = { ACCESS_MODE: 'portal', TLDRAW_BUCKET: { get: async () => image() }, BOARD_CATALOG: { idFromName: () => 'library', get: () => ({ fetch: async () => Response.json({ id: 'principal', trashedAt: null }) }) } } as unknown as CanvasEnv
		const preview = (headers: Record<string, string> = {}) => handleThumbnail(Object.assign(new Request('https://canvas.test/', { headers }), { params: { boardId: 'principal' } }) as unknown as IRequest, env)
		const first = await preview()
		expect([first.status, first.headers.get('cache-control'), first.headers.get('etag'), await first.text()]).toEqual([200, 'private, no-cache', '"v1"', 'png'])
		const again = await preview({ 'if-none-match': 'W/"v1"' })
		expect([again.status, again.headers.get('etag'), await again.text()]).toEqual([304, '"v1"', ''])
		expect((await preview({ 'if-none-match': '"v0"' })).status).toBe(200)
	})
})
