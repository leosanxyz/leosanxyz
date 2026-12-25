import { describe, expect, it, vi } from 'vitest'
import type { CanvasEnv } from './access'
import { handlePortalRequest } from './portal'

describe('signing out', () => {
	it('answers without waiting for the canvases, and still checks all of them', async () => {
		const run = vi.fn(async () => ({})), user = { id: 'ana', username: 'A01', name: 'Ana', role: 'student', version: 1, expires_at: Date.now() + 1000, completed_at: 1 }
		const deleted: string[] = [], checked: string[] = [], later: Promise<unknown>[] = []
		const env = {
			ACCESS_MODE: 'portal',
			PORTAL_DB: { prepare: (sql: string) => ({ bind: () => ({ first: async () => user, run: () => { deleted.push(sql); return run() } }) }) },
			BOARD_CATALOG: { idFromName: (name: string) => name, get: () => ({ fetch: async () => Response.json({ boards: [{ id: 'one' }, { id: 'two' }] }) }) },
			// A canvas that takes forever to wake up.
			TLDRAW_DURABLE_OBJECT: { idFromName: (name: string) => name, get: (id: string) => ({ revalidatePortalSessions: () => { checked.push(id); return new Promise(() => {}) } }) },
		} as unknown as CanvasEnv
		const request = new Request('https://canvas.test/api/portal/logout', { method: 'POST', headers: { origin: 'https://canvas.test', cookie: `__Host-xp_portal=${'a'.repeat(64)}` } })
		const response = await handlePortalRequest(request, env, { waitUntil: (work) => { later.push(work) } })
		expect(response.status).toBe(200)
		expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
		expect(deleted).toEqual(['DELETE FROM sessions WHERE token_hash = ?'])
		expect(later).toHaveLength(1)
		await vi.waitFor(() => expect(checked).toEqual(['one', 'two']))
	})
})
