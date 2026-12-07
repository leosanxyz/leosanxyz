import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CanvasEnv } from './access'
import { handleBugsRequest } from './bugs'
import { handleExamenRequest } from './examen'
import type { AuthSession } from './portalAuth'
import { PortalError } from './portalHttp'
import type { ExamRecord, ExamStudentState, ExamTeacherState } from '../shared/examen'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const MP4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`

const RP_FICHA = {
	observations: ['El salto se siente lento', 'El botón casi no responde', 'No se nota cuando pierdes', '', ''],
	moment: 'El salto entre plataformas',
	ideas: ['Agregar coyote time', 'Mostrar partículas al despegar', 'Cambiar la velocidad de caída'],
	choiceReason: 'Elijo coyote time porque el salto se siente justo sin rediseñar el nivel.',
	signals: ['Cruzo el hueco sin fallar al borde', 'Se siente respuesta inmediata al presionar espacio'],
	outOfScope: 'No voy a agregar enemigos ni niveles nuevos',
}

const PA_FICHA = {
	ticket: 'XP-42 · Mejorar feedback del inventario',
	ideas: ['Destello corto al equipar', 'Sonido suave + borde activo', 'Mensaje flotante arriba'],
	choiceReason: 'Elijo sonido suave y borde activo porque se entiende sin tapar la escena.',
	signals: ['Al equipar se nota al instante qué ítem quedó activo', 'No hay parpadeo al cambiar rápido'],
	outOfScope: 'No tocaré guardado ni cámara',
}

const RP_ENTREGA = {
	rounds: [
		{ asked: 'Agrega 120 ms de coyote time', saw: 'Ya no fallo el borde, pero permite doble salto', adjusted: 'Limité el coyote time al primer salto' },
		{ asked: '', saw: '', adjusted: '' },
		{ asked: '', saw: '', adjusted: '' },
	],
}

const PA_ENTREGA = {
	careLine: 'Quité un Debug.Log sobrante y verifiqué que el foco de teclado no se pierda al equipar.',
	prUrl: 'https://github.com/leosanxyz/demo-unity/pull/42',
}

function portal() {
	const db = new DatabaseSync(':memory:')
	for (const migration of ['0001_portal.sql', '0011_bug_reports.sql']) db.exec(readFileSync(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'))
	db.exec(`
		INSERT INTO student_groups VALUES
			('rp-g', '1.º · Resolución de problemas'),
			('pa-g', '5.º · Pipelines de animación'),
			('qa-g', 'Grupo QA');
		INSERT INTO users (id, username, name, role, created_at) VALUES ('teacher', 'LEO', 'Leo', 'teacher', 0);
	`)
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

	function student(index: number, group: string | null = 'rp-g', passCompleted = true) {
		db.prepare("INSERT OR IGNORE INTO users (id, username, name, role, group_id, created_at) VALUES (?, ?, ?, 'student', ?, 0)").run(uuid(index), `A${index}`, `Alumno ${index}`, group)
		return { user: { id: uuid(index), username: `A${index}`, name: `Alumno ${index}`, role: 'student', mustChangePassword: false }, groupId: group, passCompleted } as AuthSession
	}

	async function call<T = Record<string, never>>(session: AuthSession, method: string, route: string, data?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; error?: string }> {
		const isJson = data !== undefined && !(data instanceof Uint8Array)
		const request = new Request(`https://xp.test/api/portal/examen${route}`, { method, headers: { ...(isJson ? { 'content-type': 'application/json' } : {}), ...headers }, body: data === undefined ? undefined : isJson ? JSON.stringify(data) : data as BodyInit })
		try {
			const response = await handleExamenRequest(request, session, env, `/api/portal/examen${route.split('?')[0]}`, method)
			return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? await response.json() as T : {} as T }
		} catch (cause) {
			if (cause instanceof PortalError) return { status: cause.status, data: {} as T, error: cause.message }
			throw cause
		}
	}

	async function callBugs<T = Record<string, never>>(session: AuthSession, method: string, route: string, data?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; error?: string }> {
		const isJson = data !== undefined && !(data instanceof Uint8Array)
		const request = new Request(`https://xp.test/api/portal/bugs${route}`, { method, headers: { ...(isJson ? { 'content-type': 'application/json' } : {}), ...headers }, body: data === undefined ? undefined : isJson ? JSON.stringify(data) : data as BodyInit })
		try {
			const response = await handleBugsRequest(request, session, env, `/api/portal/bugs${route.split('?')[0]}`, method)
			return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? await response.json() as T : {} as T }
		} catch (cause) {
			if (cause instanceof PortalError) return { status: cause.status, data: {} as T, error: cause.message }
			throw cause
		}
	}

	const upload = (session: AuthSession, bytes: Uint8Array = PNG, type = 'image/png', extra: Record<string, string> = {}) =>
		call<{ id: string; kind: 'image' | 'video'; name: string; size: number }>(session, 'POST', '/files', bytes, { 'content-type': type, 'content-length': String(bytes.length), ...extra })
	const sealFicha = (session: AuthSession, payload: unknown) => call<{ exam: ExamRecord }>(session, 'PUT', '/ficha', payload)
	const saveEntrega = (session: AuthSession, payload: unknown) => call<{ exam: ExamRecord }>(session, 'PUT', '/entrega', payload)

	return { db, env, files, teacher, student, call, callBugs, upload, sealFicha, saveEntrega }
}

describe('/api/portal/examen', () => {
	it('blocks students before welcome and auto-detects track from group name', async () => {
		const { student, call } = portal()
		expect((await call(student(1, 'rp-g', false), 'GET', '')).status).toBe(403)
		expect((await call<ExamStudentState>(student(2, 'rp-g'), 'GET', '')).data).toMatchObject({ role: 'student', detectedTrack: 'rp', exam: null })
		expect((await call<ExamStudentState>(student(3, 'pa-g'), 'GET', '')).data).toMatchObject({ role: 'student', detectedTrack: 'pa', exam: null })
		expect((await call<ExamStudentState>(student(4, 'qa-g'), 'GET', '')).data).toMatchObject({ role: 'student', detectedTrack: null, exam: null })
		expect((await call<ExamStudentState>(student(5, null), 'GET', '')).data).toMatchObject({ role: 'student', detectedTrack: null, exam: null })
	})

	it('seals Step 1 immutably with server timestamp and rejects re-sealing (sequential and concurrent)', async () => {
		const { db, student, call, upload, sealFicha } = portal()
		const ana = student(1, 'rp-g')
		const beforeFile = (await upload(ana, PNG, 'image/png', { 'x-exam-slot': 'before' })).data

		// Mismatched track for RP group is refused
		expect((await sealFicha(ana, { track: 'pa', ficha: { ...PA_FICHA, before: [beforeFile] } })).status).toBe(400)

		const sealed = await sealFicha(ana, { track: 'rp', ficha: { ...RP_FICHA, before: [beforeFile] } })
		expect(sealed.status).toBe(200)
		expect(sealed.data.exam.track).toBe('rp')
		expect(typeof sealed.data.exam.fichaSealedAt).toBe('number')
		expect(sealed.data.exam.entrega).toBeNull()
		expect(sealed.data.exam.ficha.before).toHaveLength(1)

		// Re-sealing must fail with 409 and never alter Step 1 or fichaSealedAt
		const again = await sealFicha(ana, { track: 'rp', ficha: { ...RP_FICHA, moment: 'Otro momento', before: [beforeFile] } })
		expect(again.status).toBe(409)
		const stored = (await call<ExamStudentState>(ana, 'GET', '')).data.exam!
		expect(stored.track === 'rp' && stored.ficha.moment).toBe(RP_FICHA.moment)
		expect(stored.fichaSealedAt).toBe(sealed.data.exam.fichaSealedAt)

		// Sealed Antes file cannot be discarded via DELETE
		expect((await call(ana, 'DELETE', `/files/${beforeFile.id}`)).status).toBe(200)
		expect((await call(ana, 'GET', `/files/${beforeFile.id}`)).status).toBe(200)

		// Concurrent double-seal for another student: exactly one succeeds (200) and one gets 409
		const beto = student(2, 'qa-g')
		const betoBefore = (await upload(beto)).data
		const results = await Promise.all([
			sealFicha(beto, { track: 'pa', ficha: { ...PA_FICHA, before: [betoBefore] } }),
			sealFicha(beto, { track: 'pa', ficha: { ...PA_FICHA, ticket: 'XP-99', before: [betoBefore] } }),
		])
		expect(results.map((r) => r.status).sort()).toEqual([200, 409])
		expect(db.prepare('SELECT COUNT(*) AS c FROM bug_reports WHERE case_number = 2').get()).toEqual({ c: 2 })
	})

	it('rejects Step 2 until Step 1 is sealed, then allows saving & editing Step 2 while keeping Step 1 intact and cleaning orphan files', async () => {
		const { db, files, student, call, upload, sealFicha, saveEntrega } = portal()
		const ana = student(1, 'rp-g')
		const beforeFile = (await upload(ana)).data
		const promptFile = (await upload(ana)).data
		const after1 = (await upload(ana, MP4, 'video/mp4')).data

		// Step 2 before Step 1 -> 409
		expect((await saveEntrega(ana, { entrega: { ...RP_ENTREGA, firstPrompt: [promptFile], after: [after1] } })).status).toBe(409)

		// Seal Step 1 (keep only beforeFile; note unused uploads made before sealing get cleaned if seen, so upload Step 2 files after sealing)
		const sealed = await sealFicha(ana, { track: 'rp', ficha: { ...RP_FICHA, before: [beforeFile] } })
		expect(sealed.status).toBe(200)

		const p1 = (await upload(ana, PNG, 'image/png', { 'x-exam-slot': 'firstPrompt' })).data
		const a1 = (await upload(ana, MP4, 'video/mp4', { 'x-exam-slot': 'after' })).data
		const a2 = (await upload(ana, WEBM, 'video/webm', { 'x-exam-slot': 'after' })).data

		// Video in firstPrompt is rejected
		expect((await upload(ana, MP4, 'video/mp4', { 'x-exam-slot': 'firstPrompt' })).status).toBe(415)
		expect((await saveEntrega(ana, { entrega: { ...RP_ENTREGA, firstPrompt: [a1], after: [a2] } })).status).toBe(400)

		const firstSave = await saveEntrega(ana, { entrega: { ...RP_ENTREGA, firstPrompt: [p1], after: [a1] } })
		expect(firstSave.status).toBe(200)
		expect(firstSave.data.exam.entregaSentAt).toBeTypeOf('number')
		expect(firstSave.data.exam.track === 'rp' && firstSave.data.exam.entrega?.rounds).toHaveLength(1)
		// Unused a2 was cleaned up; beforeFile, p1, a1 remain
		expect(files.has(`examen/${beforeFile.id}`)).toBe(true)
		expect(files.has(`examen/${p1.id}`)).toBe(true)
		expect(files.has(`examen/${a1.id}`)).toBe(true)
		expect(files.has(`examen/${a2.id}`)).toBe(false)

		// Edit Step 2 with a new After file: Step 1 & fichaSealedAt & entregaSentAt stay intact, old a1 is cleaned up
		const a3 = (await upload(ana, PNG, 'image/png', { 'x-exam-slot': 'after' })).data
		const secondSave = await saveEntrega(ana, { entrega: { ...RP_ENTREGA, firstPrompt: [p1], after: [a3] } })
		expect(secondSave.status).toBe(200)
		expect(secondSave.data.exam.fichaSealedAt).toBe(sealed.data.exam.fichaSealedAt)
		expect(secondSave.data.exam.entregaSentAt).toBe(firstSave.data.exam.entregaSentAt)
		expect(files.has(`examen/${beforeFile.id}`)).toBe(true)
		expect(files.has(`examen/${p1.id}`)).toBe(true)
		expect(files.has(`examen/${a3.id}`)).toBe(true)
		expect(files.has(`examen/${a1.id}`)).toBe(false)
		expect((await call(ana, 'GET', `/files/${a1.id}`)).status).toBe(404)
		expect(db.prepare('SELECT case_number, revision FROM bug_reports WHERE user_id = ?').all(ana.user.id)).toEqual([{ case_number: 2, revision: 3 }])
	})

	it('validates PA Step 2 PR URL and stores PA exam cleanly', async () => {
		const { student, upload, sealFicha, saveEntrega } = portal()
		const carla = student(10, 'pa-g')
		const mov = (await upload(carla, MP4, 'video/quicktime', { 'x-exam-slot': 'before' })).data
		expect((await sealFicha(carla, { track: 'pa', ficha: { ...PA_FICHA, before: [mov] } })).status).toBe(200)

		const prompt = (await upload(carla, PNG, 'image/png', { 'x-exam-slot': 'firstPrompt' })).data
		const after = (await upload(carla, PNG, 'image/png', { 'x-exam-slot': 'after' })).data

		expect((await saveEntrega(carla, { entrega: { ...PA_ENTREGA, prUrl: 'https://github.com/org/repo', firstPrompt: [prompt], after: [after] } })).status).toBe(400)
		const saved = await saveEntrega(carla, { entrega: { ...PA_ENTREGA, firstPrompt: [prompt], after: [after] } })
		expect(saved.status).toBe(200)
		expect(saved.data.exam.track === 'pa' && saved.data.exam.entrega?.prUrl).toBe(PA_ENTREGA.prUrl)
	})

	it('is 100% isolated from /bugs (case 1) and never touches Leo\'s historical case 2 row', async () => {
		const { db, files, teacher, student, call, callBugs, upload, sealFicha } = portal()
		const ana = student(1, 'rp-g')
		db.prepare("INSERT INTO bug_reports (user_id, case_number, report_json, sent_at, updated_at) VALUES ('teacher', 2, '{\"title\":\"Ejemplo historico\"}', 0, 0)").run()

		// Ana saves a /bugs report (case 1)
		const bugImg = (await callBugs<{ id: string }>(ana, 'POST', '/files', PNG, { 'content-type': 'image/png', 'content-length': String(PNG.length) })).data
		const bugSaved = await callBugs(ana, 'PUT', '/report', {
			title: 'La palanca no baja el puente', actual: 'Jalo la palanca y el puente no baja.', expected: 'El puente debería bajar.',
			steps: ['Abre el juego', 'Jala la palanca'], unless: 'En otro nivel sí funciona bien.', times: 3, evidence: [bugImg],
		})
		expect(bugSaved.status).toBe(200)

		// Ana seals her /examen ficha (case 2)
		const examImg = (await upload(ana)).data
		expect((await sealFicha(ana, { track: 'rp', ficha: { ...RP_FICHA, before: [examImg] } })).status).toBe(200)

		// Cross-endpoint file access returns 404
		expect((await call(ana, 'GET', `/files/${bugImg.id}`)).status).toBe(404)
		expect((await call(ana, 'DELETE', `/files/${bugImg.id}`)).status).toBe(404)

		// Both R2 keys and both D1 rows coexist untouched
		expect(files.has(`bugs/${bugImg.id}`)).toBe(true)
		expect(files.has(`examen/${examImg.id}`)).toBe(true)
		expect((await callBugs<{ report: { title: string } }>(ana, 'GET', '')).data.report.title).toBe('La palanca no baja el puente')

		// Teacher cannot write to /ficha or /entrega (404), can upload preview files (201), and Leo's case 2 row is intact
		expect((await call(teacher, 'PUT', '/ficha', { track: 'rp', ficha: { ...RP_FICHA, before: [] } })).status).toBe(404)
		expect((await call(teacher, 'PUT', '/entrega', { entrega: { ...RP_ENTREGA, firstPrompt: [], after: [] } })).status).toBe(404)
		expect((await upload(teacher)).status).toBe(201)
		expect(db.prepare("SELECT report_json FROM bug_reports WHERE user_id = 'teacher' AND case_number = 2").get()).toEqual({ report_json: '{"title":"Ejemplo historico"}' })
	})

	it('enforces student privacy, teacher listing with status & PR link, and file limits', async () => {
		const { db, files, teacher, student, call, upload, sealFicha, saveEntrega } = portal()
		const ana = student(1, 'rp-g'), carla = student(2, 'pa-g'), luis = student(3, 'rp-g')
		db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(student(4, 'rp-g').user.id)

		const anaBefore = (await upload(ana)).data
		await sealFicha(ana, { track: 'rp', ficha: { ...RP_FICHA, before: [anaBefore] } })

		const carlaBefore = (await upload(carla)).data
		await sealFicha(carla, { track: 'pa', ficha: { ...PA_FICHA, before: [carlaBefore] } })
		const carlaPrompt = (await upload(carla)).data
		const carlaAfter = (await upload(carla)).data
		await saveEntrega(carla, { entrega: { ...PA_ENTREGA, firstPrompt: [carlaPrompt], after: [carlaAfter] } })

		// Luis cannot read Ana's exam or files, nor steal Ana's file
		expect((await call(luis, 'GET', `/entregas/${ana.user.id}`)).status).toBe(404)
		expect((await call(luis, 'GET', `/files/${anaBefore.id}`)).status).toBe(404)
		expect((await sealFicha(luis, { track: 'rp', ficha: { ...RP_FICHA, before: [anaBefore] } })).status).toBe(400)

		// Teacher reads list and individual deliveries
		const list = (await call<ExamTeacherState>(teacher, 'GET', '')).data
		expect(list.students.map((s) => ({ name: s.name, status: s.exam?.status ?? null, prUrl: s.exam?.prUrl ?? null, files: s.exam?.files ?? 0 }))).toEqual([
			{ name: 'Alumno 1', status: 'ficha', prUrl: null, files: 1 },
			{ name: 'Alumno 2', status: 'entrega', prUrl: PA_ENTREGA.prUrl, files: 3 },
			{ name: 'Alumno 3', status: null, prUrl: null, files: 0 },
		])
		expect((await call<{ exam: ExamRecord }>(teacher, 'GET', `/entregas/${carla.user.id}`)).data.exam.author).toBe('Alumno 2')
		expect((await call(teacher, 'GET', `/files/${carlaAfter.id}`)).status).toBe(200)

		// Upload validation: bad signature, too large, wrong MIME, and 20-file cap
		const mb = 1024 * 1024
		const beforeCount = files.size
		expect((await upload(luis, new TextEncoder().encode('<svg/>'), 'image/png')).status).toBe(400)
		expect(files.size).toBe(beforeCount)
		expect((await call(luis, 'POST', '/files', PNG, { 'content-type': 'image/png', 'content-length': String(10 * mb + 1) })).status).toBe(413)
		expect((await call(luis, 'POST', '/files', MP4, { 'content-type': 'video/mp4', 'content-length': String(50 * mb + 1) })).status).toBe(413)
		expect((await upload(luis, PNG, 'application/pdf')).status).toBe(415)
		for (let i = 0; i < 20; i++) expect((await upload(luis)).status).toBe(201)
		expect((await upload(luis)).status).toBe(409)
	})
})
