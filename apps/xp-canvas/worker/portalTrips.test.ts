import { describe, expect, it, vi } from 'vitest'
import worker from './worker'
import type { CanvasEnv } from './access'
import { canReadBoard, type AuthSession } from './portalAuth'

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }))

/** A portal where every query and every catalog read is counted: each one is a trip to another region. */
function portal({ shared = 0, role = 'student', board = {} as object | null } = {}) {
	const trips = { queries: 0, catalog: 0 }
	const row = { id: 'ana', username: 'A001', name: 'Ana', role, must_change: 0, version: 1, group_id: 'g1', completed_at: 1, expires_at: Date.now() + 60_000, shared }
	const env = {
		ACCESS_MODE: 'portal',
		PORTAL_DB: { prepare: (sql: string) => ({ bind: () => ({ first: async () => { trips.queries++; return sql.includes('FROM sessions') ? row : null } }) }) },
		BOARD_CATALOG: { idFromName: () => 'library', get: () => ({ fetch: async () => { trips.catalog++; return board ? Response.json({ id: 'principal', name: 'Clase', ...board }) : new Response(null, { status: 404 }) } }) },
	} as unknown as CanvasEnv
	const open = () => worker.fetch(new Request('https://canvas.test/api/boards/principal', { headers: { cookie: `__Host-xp_portal=${'a'.repeat(64)}` } }), env, {} as ExecutionContext)
	return { trips, env, open }
}

describe('trips to open a canvas', () => {
	it.each([
		['shared with the student', { shared: 1 }, 200],
		['not shared', { shared: 0 }, 404],
		['their own personal canvas', { board: { ownerId: 'ana' } }, 200],
		['the personal canvas of another student', { board: { ownerId: 'luis' } }, 404],
		['in the trash', { shared: 1, board: { trashedAt: 5 } }, 404],
		['missing', { shared: 1, board: null }, 404],
		['any, for the teacher', { role: 'teacher' }, 200],
	])('asks once for the session and once for the canvas: %s', async (_, state, status) => {
		const { trips, open } = portal(state)
		expect((await open()).status).toBe(status)
		expect(trips).toEqual({ queries: 1, catalog: 1 })
	})
	it('never reuses the permission of one canvas for another', async () => {
		const { trips, env } = portal({ board: null })
		const session = { user: { id: 'ana', role: 'student' }, groupId: 'g1', passCompleted: true, canvas: { id: 'principal', shared: true } } as AuthSession
		expect(await canReadBoard(session, 'principal', env)).toBe(true)
		expect(trips.queries).toBe(0)
		expect(await canReadBoard(session, '11111111-2222-3333-4444-555555555555', env)).toBe(false)
		expect(trips.queries).toBe(1)
	})
})
