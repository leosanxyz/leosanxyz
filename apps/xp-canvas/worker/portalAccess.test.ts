import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import type { CanvasEnv } from './access'
import { hashToken } from './portalAuth'
import worker from './worker'

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }))

type Value = string | number | null

it('shares a canvas with everyone in the same number of trips, and refuses who does not exist', async () => {
	const db = new DatabaseSync(':memory:'), token = 'a'.repeat(64)
	try {
		for (const migration of ['0001_portal.sql', '0002_passes.sql']) db.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'))
		const user = db.prepare('INSERT INTO users (id, username, name, role, must_change, created_at) VALUES (?, ?, ?, ?, 0, 1)')
		user.run('teacher', 'LEO', 'Leo', 'teacher')
		const students = Array.from({ length: 99 }, (_, i) => `alumno-${i}`)
		for (const id of students) user.run(id, id.toUpperCase(), id, 'student')
		db.exec("INSERT INTO student_groups (id, name) VALUES ('grupo', 'Clase')")
		db.prepare('INSERT INTO sessions (token_hash, user_id, user_version, expires_at) VALUES (?, ?, 1, ?)').run(await hashToken(token), 'teacher', Date.now() + 60_000)

		let trips = 0
		const statement = (sql: string, values: Value[] = []) => ({
			bind: (...next: Value[]) => statement(sql, next),
			first: async () => { trips++; return db.prepare(sql).get(...values) ?? null },
			all: async () => { trips++; return { results: db.prepare(sql).all(...values) } },
			now: () => db.prepare(sql).run(...values),
		})
		const env = {
			ACCESS_MODE: 'portal',
			PORTAL_DB: { prepare: (sql: string) => statement(sql), batch: async (list: { now: () => void }[]) => { trips++; for (const item of list) item.now() } },
			BOARD_CATALOG: { idFromName: (name: string) => name, get: () => ({ fetch: async () => Response.json({ id: 'principal', trashedAt: null }) }) },
			TLDRAW_DURABLE_OBJECT: { idFromName: (name: string) => name, get: () => ({ revalidatePortalSessions: async () => {} }) },
		} as unknown as CanvasEnv
		const share = async (grants: { kind: string; subjectId: string }[]) => {
			trips = 0
			const response = await worker.fetch(new Request('https://canvas.test/api/portal/boards/principal/access', {
				method: 'PUT', body: JSON.stringify({ grants }),
				headers: { origin: 'https://canvas.test', cookie: `__Host-xp_portal=${token}`, 'content-type': 'application/json' },
			}), env, {} as ExecutionContext)
			return { status: response.status, trips, saved: db.prepare('SELECT COUNT(*) AS n FROM board_grants').get().n }
		}
		const person = (subjectId: string) => ({ kind: 'user', subjectId }), group = { kind: 'group', subjectId: 'grupo' }

		const one = await share([group])
		expect(one).toEqual({ status: 200, trips: one.trips, saved: 1 })
		expect(await share([group, ...students.map(person)])).toEqual({ status: 200, trips: one.trips, saved: 100 })
		// A refusal leaves the saved access as it was.
		for (const grants of [[person('nadie')], [person('teacher')], [person('grupo')], [group, person('alumno-1'), person('nadie')], [{ kind: 'group', subjectId: 'alumno-1' }]]) {
			expect(await share(grants)).toMatchObject({ status: 400, saved: 100 })
		}
		expect(await share([person('alumno-1'), person('alumno-1')])).toMatchObject({ status: 200, saved: 1 })
		expect(await share([])).toMatchObject({ status: 200, saved: 0 })
	} finally { db.close() }
})
