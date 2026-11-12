import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CanvasEnv } from './access'
import { handleBugsRequest } from './bugs'
import type { AuthSession } from './portalAuth'
import { PortalError } from './portalHttp'
import { BUG_COMPLAINTS } from './bugComplaints'
import type { BugReport, BugsStudentState, BugsTeacherState } from '../shared/bugs'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const REPORT = {
	title: 'La palanca no baja el puente', actual: 'Jalo la palanca y el puente se queda arriba.', expected: 'El puente debería bajar.',
	steps: ['Camina al río', 'Jala la palanca dos veces'], unless: 'Si la jalo una sola vez, sí baja.', frequency: 'always',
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
	const upload = (session: AuthSession, number: number, bytes: Uint8Array = PNG, type = 'image/png', length = bytes.length) => call<{ id: string }>(session, 'POST', `/files?case=${number}`, bytes, { 'content-type': type, 'content-length': String(length) })
	const caseOf = async (session: AuthSession) => (await call<BugsStudentState>(session, 'GET', '')).data.cases[0].number
	/** A student with a case and a report sent. */
	async function reported(session: AuthSession) {
		const number = await caseOf(session), file = (await upload(session, number)).data
		const sent = await call<{ report: BugReport }>(session, 'PUT', `/reports/${number}`, { ...REPORT, evidence: [file] })
		return { number, file, sent }
	}
	return { db, env, files, teacher, student, call, upload, caseOf, reported }
}

describe('cases of the bug hunt', () => {
	it('hands a group its seventeen cases once each, keeps every student on theirs, and has none left for the eighteenth', async () => {
		const { student, call, caseOf } = portal()
		const group = Array.from({ length: 17 }, (_, index) => student(index))
		const numbers = await Promise.all(group.map(caseOf))
		expect([...numbers].sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
		expect(await Promise.all(group.map(caseOf))).toEqual(numbers)
		expect((await call<BugsStudentState>(student(17), 'GET', '')).data).toEqual({ role: 'student', cases: [], canTakeAnother: false })
		// Another group, and the students without one, hand out their own.
		expect(await caseOf(student(18, 'b'))).toBeGreaterThanOrEqual(4)
		expect(await caseOf(student(19, null))).toBeGreaterThanOrEqual(4)
	})
	it('gives one case to a student who opens the page twice at once', async () => {
		const { db, student, call } = portal()
		const ana = student(1)
		await Promise.all([call(ana, 'GET', ''), call(ana, 'GET', ''), call(ana, 'GET', '')])
		expect(db.prepare('SELECT COUNT(*) AS count FROM bug_cases').get()).toEqual({ count: 1 })
	})
	it('waits for the welcome and gives another case only after a report, one nobody holds', async () => {
		const { teacher, student, call, caseOf, reported } = portal()
		expect((await call(student(1, 'a', false), 'GET', '')).status).toBe(403)
		const ana = student(2), luis = student(3), taken = await caseOf(luis)
		const first = await caseOf(ana)
		expect((await call(ana, 'POST', '/cases')).error).toBe('Primero envía el reporte del caso que tienes.')
		await reported(ana)
		// A report Leo could not repeat comes first.
		const judge = (verdict: string | null) => call(teacher, 'POST', `/reports/${ana.user.id}/${first}/verdict`, { verdict, note: '', revision: 1 })
		await judge('failed')
		expect((await call<BugsStudentState>(ana, 'GET', '')).data.canTakeAnother).toBe(false)
		expect((await call(ana, 'POST', '/cases')).error).toBe('Primero corrige el reporte que Leo no pudo repetir.')
		await judge(null)
		expect((await call<BugsStudentState>(ana, 'GET', '')).data.canTakeAnother).toBe(true)
		const more = await call<BugsStudentState>(ana, 'POST', '/cases')
		const cases = more.data.cases.map((item) => item.number)
		expect([more.status, cases.length, cases[0], more.data.canTakeAnother]).toEqual([201, 2, first, false])
		expect([first, taken]).not.toContain(cases[1])
	})
})

describe('the player\'s complaint of each case', () => {
	it('has one for every case from 1 to 20, each a different quote', () => {
		expect(Object.keys(BUG_COMPLAINTS).map(Number)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1))
		expect(new Set(Object.values(BUG_COMPLAINTS)).size).toBe(20)
		expect(Object.values(BUG_COMPLAINTS).every((text) => /^«.+»$/.test(text))).toBe(true)
		expect([BUG_COMPLAINTS[1], BUG_COMPLAINTS[15], BUG_COMPLAINTS[20]]).toEqual(['«La manzana me cura menos de lo que debería.»', '«¡Una manzana me quitó vida!»', '«La máquina me da gemas de más.»'])
	})
	it('reaches a student only for the cases they hold, before and after the report and with a second case', async () => {
		const { db, teacher, student, call, upload, caseOf, reported } = portal()
		const ana = student(1), luis = student(2)
		const others = (state: unknown, own: number[]) => Object.entries(BUG_COMPLAINTS).filter(([number, text]) => !own.includes(Number(number)) && JSON.stringify(state).includes(text)).map(([number]) => Number(number))
		const first = (await call<BugsStudentState>(ana, 'GET', '')).data
		expect(first.cases[0].complaint).toBe(BUG_COMPLAINTS[first.cases[0].number])
		expect(others(first, [first.cases[0].number])).toEqual([])
		const { number, sent } = await reported(ana)
		expect(sent.data.report.complaint).toBe(BUG_COMPLAINTS[number])
		const more = (await call<BugsStudentState>(ana, 'POST', '/cases')).data, own = more.cases.map((item) => item.number)
		expect(more.cases.map((item) => item.complaint)).toEqual(own.map((item) => BUG_COMPLAINTS[item]))
		expect(others(more, own)).toEqual([])
		// Asking for a case that is not theirs, by their own id or someone else's, gives no complaint away.
		const elsewhere = [1, 2, 3, ...Array.from({ length: 17 }, (_, index) => index + 4)].filter((item) => !own.includes(item))
		for (const other of elsewhere) expect(others((await call(ana, 'GET', `/reports/${ana.user.id}/${other}`)).data, [])).toEqual([])
		expect(others(await call(luis, 'GET', `/reports/${ana.user.id}/${number}`), [])).toEqual([])
		// What a student sends cannot change it.
		const theirs = await caseOf(luis), file = (await upload(luis, theirs)).data
		const forged = await call<{ report: BugReport }>(luis, 'PUT', `/reports/${theirs}`, { ...REPORT, complaint: BUG_COMPLAINTS[1], evidence: [file] })
		expect([forged.status, forged.data.report.complaint]).toEqual([200, BUG_COMPLAINTS[theirs]])
		expect(db.prepare('SELECT report_json FROM bug_reports WHERE user_id = ?').get(luis.user.id)?.report_json).not.toContain('complaint')
		// Leo reads it with the report, and has the ones of his examples from the start.
		expect((await call<{ report: BugReport }>(teacher, 'GET', `/reports/${ana.user.id}/${number}`)).data.report.complaint).toBe(BUG_COMPLAINTS[number])
		expect((await call<BugsTeacherState>(teacher, 'GET', '')).data.demos.map((demo) => demo.complaint)).toEqual([BUG_COMPLAINTS[1], BUG_COMPLAINTS[2], BUG_COMPLAINTS[3]])
	})
})

describe('reports of the bug hunt', () => {
	it('refuses an incomplete report with what is missing and keeps the evidence to what the student uploaded', async () => {
		const { student, call, caseOf, upload } = portal()
		const ana = student(1), luis = student(2), number = await caseOf(ana), other = await caseOf(luis)
		expect((await call(ana, 'PUT', `/reports/${number}`, { ...REPORT, steps: ['Uno'], frequency: 'nunca', evidence: [] })).error).toBe('Escribe al menos dos pasos para repetirlo. Elige cada cuánto pasa. Sube al menos una captura.')
		const stolen = (await upload(luis, other)).data
		expect((await call(ana, 'PUT', `/reports/${number}`, { ...REPORT, evidence: [stolen] })).status).toBe(400)
		expect((await call(ana, 'PUT', `/reports/${other}`, { ...REPORT, evidence: [stolen] })).status).toBe(404)
		expect((await call(ana, 'PUT', '/reports/1', { ...REPORT, evidence: [] })).status).toBe(404)
	})
	it('checks what a file is and how much it weighs before keeping it', async () => {
		const { files, student, caseOf, upload } = portal()
		const ana = student(1), number = await caseOf(ana), megabyte = 1024 * 1024
		expect((await upload(ana, number, new TextEncoder().encode('<script>alert(1)</script>'))).status).toBe(400)
		expect(files.size).toBe(0)
		expect((await upload(ana, number, PNG, 'image/png', 10 * megabyte + 1)).status).toBe(413)
		expect((await upload(ana, number, PNG, 'video/mp4', 50 * megabyte + 1)).status).toBe(413)
		expect((await upload(ana, number, PNG, 'application/pdf')).status).toBe(415)
		expect((await upload(ana, number, PNG, 'image/svg+xml')).status).toBe(415)
		expect((await upload(ana, 3)).status).toBe(404)
		for (let count = 0; count < 12; count++) expect((await upload(ana, number)).status).toBe(201)
		expect((await upload(ana, number)).status).toBe(409)
	})
	it('lets a student read only their own report and files', async () => {
		const { teacher, student, call, reported } = portal()
		const ana = student(1), luis = student(2), outsider = student(3, 'b')
		const { number, file } = await reported(ana)
		for (const other of [luis, outsider]) {
			expect((await call(other, 'GET', `/reports/${ana.user.id}/${number}`)).status).toBe(404)
			expect((await call(other, 'GET', `/files/${file.id}`)).status).toBe(404)
			expect((await call(other, 'POST', `/reports/${ana.user.id}/${number}/verdict`, { verdict: 'repeated', note: '', revision: 1 })).status).toBe(404)
			expect(JSON.stringify((await call(other, 'GET', '')).data)).not.toMatch(/Alumno 1|La palanca/)
		}
		expect((await call(luis, 'GET', '/reports/teacher/1')).status).toBe(404)
		expect((await call<{ report: BugReport }>(ana, 'GET', `/reports/${ana.user.id}/${number}`)).data.report.title).toBe(REPORT.title)
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(200)
		expect((await call(ana, 'POST', `/reports/${ana.user.id}/${number}/verdict`, { verdict: 'repeated', note: '', revision: 1 })).status).toBe(404)
		expect((await call<{ report: BugReport }>(teacher, 'GET', `/reports/${ana.user.id}/${number}`)).data.report.author).toBe('Alumno 1')
		expect((await call(teacher, 'GET', `/files/${file.id}`)).status).toBe(200)
	})
	it('ties a verdict to the text Leo read, clears it on a resend and closes a repeated report', async () => {
		const { files, teacher, student, call, upload, reported } = portal()
		const ana = student(1), { number, file, sent } = await reported(ana)
		expect([sent.data.report.revision, sent.data.report.verdict]).toEqual([1, null])
		const verdict = (data: unknown) => call<{ report: BugReport }>(teacher, 'POST', `/reports/${ana.user.id}/${number}/verdict`, data)
		expect((await verdict({ verdict: 'failed', note: ' No encontré la palanca. ', revision: 1 })).data.report).toMatchObject({ verdict: 'failed', note: 'No encontré la palanca.' })
		// The correction swaps the capture: the old one is deleted with its file.
		const next = (await upload(ana, number)).data
		const again = await call<{ report: BugReport }>(ana, 'PUT', `/reports/${number}`, { ...REPORT, title: 'La palanca de piedra no baja el puente', evidence: [next] })
		expect(again.data.report).toMatchObject({ revision: 2, verdict: null, note: '', evidence: [{ id: next.id, kind: 'image' }] })
		expect([...files.keys()]).toEqual([`bugs/${next.id}`])
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(404)
		expect((await verdict({ verdict: 'repeated', note: '', revision: 1 })).status).toBe(409)
		expect((await verdict({ verdict: 'maybe', note: '', revision: 2 })).status).toBe(400)
		expect((await verdict({ verdict: 'repeated', note: '', revision: 2 })).status).toBe(200)
		expect((await call(ana, 'PUT', `/reports/${number}`, { ...REPORT, evidence: [next] })).error).toBe('Leo ya repitió este bug con tu reporte. Ya no hace falta corregirlo.')
		// Leo can take a verdict back.
		expect((await verdict({ verdict: null, note: '', revision: 2 })).data.report.verdict).toBeNull()
	})
	it('keeps the evidence of the report that stays when two resends cross', async () => {
		const { files, student, call, upload, reported } = portal()
		const ana = student(1), { number, file } = await reported(ana)
		const other = (await upload(ana, number)).data
		const statuses = (await Promise.all([file, other].map((evidence) => call(ana, 'PUT', `/reports/${number}`, { ...REPORT, evidence: [evidence] })))).map((result) => result.status)
		const stored = (await call<{ report: BugReport }>(ana, 'GET', `/reports/${ana.user.id}/${number}`)).data.report
		expect(statuses).toContain(200)
		expect([...files.keys()]).toEqual(stored.evidence.map((item) => `bugs/${item.id}`))
		expect((await call(ana, 'GET', `/files/${stored.evidence[0].id}`)).status).toBe(200)
	})
	it('leaves alone a capture uploaded while a resend is on its way', async () => {
		const { env, student, call, upload, reported } = portal()
		const ana = student(1), { number, file } = await reported(ana)
		// Another tab's upload lands after the resend read the case's files and before it writes.
		const db = env.PORTAL_DB as unknown as { batch: (statements: unknown[]) => Promise<unknown> }, batch = db.batch
		let late = ''
		db.batch = async (statements) => { db.batch = batch; late = (await upload(ana, number)).data.id; return batch(statements) }
		expect((await call(ana, 'PUT', `/reports/${number}`, { ...REPORT, evidence: [file] })).status).toBe(200)
		expect((await call(ana, 'GET', `/files/${late}`)).status).toBe(200)
	})
	it('frees the room of a capture the student takes out, but not one the sent report still shows', async () => {
		const { files, student, call, caseOf, upload, reported } = portal()
		const ana = student(1), luis = student(2), number = await caseOf(ana)
		for (let count = 0; count < 12; count++) {
			const { id } = (await upload(ana, number)).data
			expect((await call(luis, 'DELETE', `/files/${id}`)).status).toBe(404)
			expect((await call(ana, 'DELETE', `/files/${id}`)).status).toBe(200)
		}
		expect(files.size).toBe(0)
		const { file } = await reported(ana)
		expect((await call(ana, 'DELETE', `/files/${file.id}`)).status).toBe(200)
		expect((await call(ana, 'GET', `/files/${file.id}`)).status).toBe(200)
	})
	it('shows Leo every student with their case and state, and keeps his examples to cases 1 to 3', async () => {
		const { db, teacher, student, call, upload, caseOf, reported } = portal()
		const ana = student(1), luis = student(2)
		student(3)
		db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(student(4).user.id)
		const { number } = await reported(ana), waiting = await caseOf(luis)
		const file = (await upload(teacher, 1)).data
		expect((await call(teacher, 'PUT', '/reports/1', { ...REPORT, evidence: [file] })).status).toBe(200)
		expect((await upload(teacher, 4)).status).toBe(404)
		expect((await call(teacher, 'PUT', '/reports/4', { ...REPORT, evidence: [file] })).status).toBe(404)
		expect((await call(teacher, 'POST', '/cases')).status).toBe(404)
		const list = (await call<BugsTeacherState>(teacher, 'GET', '')).data
		expect(list.demos.map((demo) => demo.status)).toEqual(['sent', 'none', 'none'])
		expect(list.students.map((item) => [item.name, item.groupId, item.cases.map((summary) => [summary.number, summary.status, summary.title])])).toEqual([
			['Alumno 1', 'a', [[number, 'sent', REPORT.title]]], ['Alumno 2', 'a', [[waiting, 'none', '']]], ['Alumno 3', 'a', []],
		])
	})
})
