import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CanvasEnv } from './access'
import { handleBugsRequest } from './bugs'
import type { AuthSession } from './portalAuth'
import { PortalError } from './portalHttp'
import { OWN_CASE, type BugReport, type BugsStudentState, type BugsTeacherState } from '../shared/bugs'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const REPORT = {
	title: 'La palanca no baja el puente', actual: 'Jalo la palanca y el puente se queda arriba.', expected: 'El puente debería bajar.',
	steps: ['Camina al río', 'Jala la palanca dos veces'], unless: 'Si la jalo una sola vez, sí baja.', times: 5,
}

/** D1 over node:sqlite and a bucket in memory, enough for the bug-report routes. */
function portal() {
	const db = new DatabaseSync(':memory:')
	for (const migration of ['0001_portal.sql', '0011_bug_reports.sql']) db.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'))
	db.exec("INSERT INTO student_groups VALUES ('a', 'Grupo A'), ('b', 'Grupo B'); INSERT INTO users (id, username, name, role, created_at) VALUES ('teacher', 'LEO', 'Leo', 'teacher', 0)")
	const statement = (sql: string, values: unknown[] = []) => ({
		bind: (...next: unknown[]) => statement(sql, next),
		run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
		first: async () => db.prepare(sql).get(...values) ?? null,
		all: async () => ({ results: db.prepare(sql).all(...values) }),
	})
	const files = new Map<string, Uint8Array>()
	const bucket = {
		put: async (key: string, body: ReadableStream) => { files.set(key, new Uint8Array(await new Response(body).arrayBuffer())) },
		get: async (key: string, options?: { range?: { offset: number; length: number } }) => {
			const bytes = files.get(key)
			if (!bytes) return null
			const part = options?.range ? bytes.slice(options.range.offset, options.range.offset + options.range.length) : bytes
			return { size: bytes.length, body: part, arrayBuffer: async () => part.buffer }
		},
		delete: async (keys: string | string[]) => { for (const key of [keys].flat()) files.delete(key) },
	}
	const env = { PORTAL_DB: { prepare: (sql: string) => statement(sql), batch: (statements: { run: () => Promise<unknown> }[]) => Promise.all(statements.map((item) => item.run())) }, TLDRAW_BUCKET: bucket } as unknown as CanvasEnv
	const teacher = { user: { id: 'teacher', username: 'LEO', name: 'Leo', role: 'teacher', mustChangePassword: false }, groupId: null, passCompleted: false } as AuthSession
	function student(index: number, group: string | null = 'a', passCompleted = true) {
		db.prepare("INSERT OR IGNORE INTO users (id, username, name, role, group_id, created_at) VALUES (?, ?, ?, 'student', ?, 0)").run(uuid(index), `A${index}`, `Alumno ${index}`, group)
		return { user: { id: uuid(index), username: `A${index}`, name: `Alumno ${index}`, role: 'student', mustChangePassword: false }, groupId: group, passCompleted } as AuthSession
	}
	/** One request as the router hands it over. Refusals come back as their status, like the portal answers them. */
	async function call<T = Record<string, never>>(session: AuthSession, method: string, route: string, data?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; error?: string }> {
		const json = data !== undefined && !(data instanceof Uint8Array)
		const request = new Request(`https://xp.test/api/portal/bugs${route}`, { method, headers: { ...(json ? { 'content-type': 'application/json' } : {}), ...headers }, body: data === undefined ? undefined : json ? JSON.stringify(data) : data as BodyInit })
		try {
			const response = await handleBugsRequest(request, session, env, `/api/portal/bugs${route.split('?')[0]}`, method)
			return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? await response.json() as T : {} as T }
		} catch (cause) {
			if (cause instanceof PortalError) return { status: cause.status, data: {} as T, error: cause.message }
			throw cause
		}
	}
	const upload = (session: AuthSession, bytes: Uint8Array = PNG, type = 'image/png', length = bytes.length) => call<{ id: string }>(session, 'POST', '/files', bytes, { 'content-type': type, 'content-length': String(length) })
	const save = (session: AuthSession, report: unknown) => call<{ report: BugReport }>(session, 'PUT', '/report', report)
	/** A student with a report saved. */
	async function reported(session: AuthSession) {
		const file = (await upload(session)).data
		return { file, sent: await save(session, { ...REPORT, evidence: [file] }) }
	}
	return { db, env, files, teacher, student, call, upload, save, reported }
}

describe('the report of a bug in the student\'s own game', () => {
	it('waits for the welcome and starts with no report', async () => {
		const { student, call } = portal()
		expect((await call(student(1, 'a', false), 'GET', '')).status).toBe(403)
		expect((await call<BugsStudentState>(student(2), 'GET', '')).data).toEqual({ role: 'student', report: null })
	})
	it('refuses an incomplete report with what is missing and keeps the evidence to what the student uploaded', async () => {
		const { student, upload, save } = portal()
		const ana = student(1), luis = student(2)
		expect((await save(ana, { ...REPORT, steps: ['Uno'], times: 0, evidence: [] })).error).toBe('Escribe al menos dos pasos desde que abres el juego. Di cuántas veces seguidas lo hiciste pasar. Sube al menos una captura.')
		expect((await save(ana, { ...REPORT, times: '5', evidence: [] })).error).toMatch(/^Di cuántas veces seguidas/)
		const stolen = (await upload(luis)).data
		expect((await save(ana, { ...REPORT, evidence: [stolen] })).status).toBe(400)
	})
	it('saves the report under OWN_CASE, edits it in place and drops the captures it no longer shows', async () => {
		const { db, files, student, call, upload, save, reported } = portal()
		const ana = student(1), { file, sent } = await reported(ana)
		expect(sent.data.report).toMatchObject({ title: REPORT.title, times: 5, author: 'Alumno 1', username: 'A1', evidence: [{ id: file.id, kind: 'image' }] })
		const after = (await upload(ana)).data
		const again = await save(ana, { ...REPORT, title: 'La palanca de piedra no baja el puente', evidence: [after] })
		expect(again.data.report).toMatchObject({ title: 'La palanca de piedra no baja el puente', sentAt: sent.data.report.sentAt })
		expect([...files.keys()]).toEqual([`bugs/${after.id}`])
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(404)
		expect(db.prepare('SELECT case_number, revision FROM bug_reports').all()).toEqual([{ case_number: OWN_CASE, revision: 2 }])
		expect((await call<BugsStudentState>(ana, 'GET', '')).data.report?.title).toBe('La palanca de piedra no baja el puente')
	})
	it('leaves historical cases untouched: class 23 (case 1), /examen (case 2), class 18 (case 7) and Leo\'s examples', async () => {
		const { db, teacher, student, call, upload, reported } = portal()
		const ana = student(1)
		db.prepare(
			"INSERT INTO bug_reports (user_id, case_number, report_json, sent_at, updated_at) VALUES (?, 1, '{\"title\":\"Clase 23\"}', 0, 0), (?, 2, '{\"track\":\"rp\"}', 0, 0), (?, 7, '{}', 0, 0), ('teacher', 1, '{\"title\":\"Ejemplo\"}', 0, 0), ('teacher', 3, '{\"title\":\"Ejemplo 3\"}', 0, 0)",
		).run(ana.user.id, ana.user.id, ana.user.id)
		await reported(ana)
		expect((await call(teacher, 'PUT', '/report', { ...REPORT, evidence: [] })).status).toBe(404)
		expect((await upload(teacher)).status).toBe(201)
		expect(db.prepare('SELECT user_id, case_number, report_json FROM bug_reports WHERE case_number != ? OR user_id = ? ORDER BY user_id, case_number').all(OWN_CASE, 'teacher')).toEqual([
			{ user_id: ana.user.id, case_number: 1, report_json: '{"title":"Clase 23"}' },
			{ user_id: ana.user.id, case_number: 2, report_json: '{"track":"rp"}' },
			{ user_id: ana.user.id, case_number: 7, report_json: '{}' },
			{ user_id: 'teacher', case_number: 1, report_json: '{"title":"Ejemplo"}' },
			{ user_id: 'teacher', case_number: 3, report_json: '{"title":"Ejemplo 3"}' },
		])
	})
	it('checks what a file is and how much it weighs before keeping it, and takes two videos at most', async () => {
		const { files, student, upload } = portal()
		const ana = student(1), megabyte = 1024 * 1024
		expect((await upload(ana, new TextEncoder().encode('<script>alert(1)</script>'))).status).toBe(400)
		expect(files.size).toBe(0)
		expect((await upload(ana, PNG, 'image/png', 10 * megabyte + 1)).status).toBe(413)
		expect((await upload(ana, PNG, 'video/mp4', 50 * megabyte + 1)).status).toBe(413)
		expect((await upload(ana, PNG, 'application/pdf')).status).toBe(415)
		expect((await upload(ana, PNG, 'image/svg+xml')).status).toBe(415)
		for (let count = 0; count < 12; count++) expect((await upload(ana)).status).toBe(201)
		expect((await upload(ana)).status).toBe(409)
	})
	it('lets a student read only their own report and files', async () => {
		const { teacher, student, call, reported } = portal()
		const ana = student(1), luis = student(2), outsider = student(3, 'b')
		const { file } = await reported(ana)
		for (const other of [luis, outsider]) {
			expect((await call(other, 'GET', `/reports/${ana.user.id}`)).status).toBe(404)
			expect((await call(other, 'GET', `/files/${file.id}`)).status).toBe(404)
			expect(JSON.stringify((await call(other, 'GET', '')).data)).not.toMatch(/Alumno 1|La palanca/)
		}
		expect((await call<{ report: BugReport }>(ana, 'GET', `/reports/${ana.user.id}`)).data.report.title).toBe(REPORT.title)
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(200)
		expect((await call<{ report: BugReport }>(teacher, 'GET', `/reports/${ana.user.id}`)).data.report.author).toBe('Alumno 1')
		expect((await call(teacher, 'GET', `/files/${file.id}`)).status).toBe(200)
	})
	it('keeps the evidence of the report that stays when two saves cross', async () => {
		const { files, student, call, upload, save, reported } = portal()
		const ana = student(1), { file } = await reported(ana)
		const other = (await upload(ana)).data
		const statuses = (await Promise.all([file, other].map((evidence) => save(ana, { ...REPORT, evidence: [evidence] })))).map((result) => result.status)
		const stored = (await call<{ report: BugReport }>(ana, 'GET', `/reports/${ana.user.id}`)).data.report
		expect(statuses).toContain(200)
		expect([...files.keys()]).toEqual(stored.evidence.map((item) => `bugs/${item.id}`))
	})
	it('leaves alone a capture uploaded while a save is on its way', async () => {
		const { env, student, call, upload, save, reported } = portal()
		const ana = student(1), { file } = await reported(ana)
		const db = env.PORTAL_DB as unknown as { batch: (statements: unknown[]) => Promise<unknown> }, batch = db.batch
		let late = ''
		db.batch = async (statements) => { db.batch = batch; late = (await upload(ana)).data.id; return batch(statements) }
		expect((await save(ana, { ...REPORT, evidence: [file] })).status).toBe(200)
		expect((await call(ana, 'GET', `/files/${late}`)).status).toBe(200)
	})
	it('frees the room of a capture the student takes out, but not one the saved report still shows', async () => {
		const { files, student, call, upload, reported } = portal()
		const ana = student(1), luis = student(2)
		for (let count = 0; count < 12; count++) {
			const { id } = (await upload(ana)).data
			expect((await call(luis, 'DELETE', `/files/${id}`)).status).toBe(404)
			expect((await call(ana, 'DELETE', `/files/${id}`)).status).toBe(200)
		}
		expect(files.size).toBe(0)
		const { file } = await reported(ana)
		expect((await call(ana, 'DELETE', `/files/${file.id}`)).status).toBe(200)
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(200)
	})
	it('shows Leo every active student with their report\'s title, time and evidence count', async () => {
		const { db, teacher, student, call, reported } = portal()
		const ana = student(1)
		student(2)
		db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(student(3).user.id)
		const { sent } = await reported(ana)
		const list = (await call<BugsTeacherState>(teacher, 'GET', '')).data
		expect(list.groups.map((group) => group.name)).toEqual(['Grupo A', 'Grupo B'])
		expect(list.students.map((item) => [item.name, item.username, item.groupId, item.report])).toEqual([
			['Alumno 1', 'A1', 'a', { title: REPORT.title, files: 1, updatedAt: sent.data.report.updatedAt }], ['Alumno 2', 'A2', 'a', null],
		])
	})
})
