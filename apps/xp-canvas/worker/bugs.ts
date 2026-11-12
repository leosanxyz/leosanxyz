import type { CanvasEnv } from './access'
import { hasExpectedFileSignature, parseByteRange } from './assetUploads'
import { portalDb, type AuthSession } from './portalAuth'
import { body, json, PortalError } from './portalHttp'
import { BUG_COMPLAINTS } from './bugComplaints'
import type { StudentGroup } from '../shared/portal'
import {
	BUG_FREQUENCIES, BUG_IMAGE_BYTES, BUG_IMAGE_TYPES, BUG_VIDEO_BYTES, BUG_VIDEO_TYPES, DEMO_CASES, FILES_PER_CASE, FIRST_STUDENT_CASE, IMAGES_MAX,
	LAST_STUDENT_CASE, NOTE_MAX, STEP_MAX, STEPS_MAX, TEXT_MAX, TITLE_MAX, VIDEOS_MAX, bugStatus, evidenceProblem, reportProblems,
	type BugDraft, type BugFile, type BugFrequency, type BugReport, type BugSummary, type BugVerdict, type BugsStudentState, type BugsTeacherState,
} from '../shared/bugs'

type ReportRow = { user_id: string; case_number: number; report_json: string; sent_at: number; updated_at: number; revision: number; verdict: BugVerdict | null; note: string; name: string }
type FileRow = BugFile & { user_id: string; case_number: number; mime: string }

const REPORT = 'SELECT r.*, u.name FROM bug_reports r JOIN users u ON u.id = r.user_id'
const fileKey = (id: string) => `bugs/${id}`
/** The ids of the files a stored report shows; binds the report's user and case. */
const SHOWN = "SELECT json_extract(shown.value, '$.id') FROM bug_reports report, json_each(report.report_json, '$.evidence') shown WHERE report.user_id = ? AND report.case_number = ?"
const random = (below: number) => Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * below)

function toReport(row: ReportRow): BugReport {
	return { ...JSON.parse(row.report_json) as BugDraft & { frequency: BugFrequency }, userId: row.user_id, author: row.name, caseNumber: row.case_number, complaint: BUG_COMPLAINTS[row.case_number] ?? '', sentAt: row.sent_at, updatedAt: row.updated_at, revision: row.revision, verdict: row.verdict, note: row.note }
}

async function caseNumbers(env: CanvasEnv, userId: string) {
	const { results } = await portalDb(env).prepare('SELECT case_number FROM bug_cases WHERE user_id = ? ORDER BY assigned_at, case_number').bind(userId).all<{ case_number: number }>()
	return results.map((row) => row.case_number)
}

async function freeCases(env: CanvasEnv, group: string) {
	const { results } = await portalDb(env).prepare('SELECT case_number FROM bug_cases WHERE group_key = ?').bind(group).all<{ case_number: number }>()
	const taken = new Set(results.map((row) => row.case_number)), free: number[] = []
	for (let number = FIRST_STUDENT_CASE; number <= LAST_STUDENT_CASE; number++) if (!taken.has(number)) free.push(number)
	return free
}

/**
 * Gives the student a case nobody in their group holds. `held` is how many cases they have now: the insert only goes through
 * while that still holds, so two tabs opened at once end with one case. The table's unique key settles two students racing for a number.
 */
async function assign(env: CanvasEnv, userId: string, group: string, held: number) {
	for (let attempt = 0; attempt < 5; attempt++) {
		const free = await freeCases(env, group)
		if (!free.length) return false
		const result = await portalDb(env).prepare('INSERT OR IGNORE INTO bug_cases (user_id, case_number, group_key, assigned_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bug_cases WHERE user_id = ?) = ?')
			.bind(userId, free[random(free.length)], group, Date.now(), userId, held).run()
		if (result.meta.changes || (await caseNumbers(env, userId)).length !== held) return true
	}
	return false
}

async function studentState(session: AuthSession, env: CanvasEnv): Promise<BugsStudentState> {
	const userId = session.user.id, group = session.groupId ?? ''
	let numbers = await caseNumbers(env, userId)
	if (!numbers.length && await assign(env, userId, group, 0)) numbers = await caseNumbers(env, userId)
	const { results } = await portalDb(env).prepare(`${REPORT} WHERE r.user_id = ?`).bind(userId).all<ReportRow>()
	const cases = numbers.map((number) => { const row = results.find((item) => item.case_number === number); return { number, complaint: BUG_COMPLAINTS[number] ?? '', report: row ? toReport(row) : null } })
	// Another case is for whoever is done with theirs: every report sent, and none that Leo could not repeat still waiting for its correction.
	return { role: 'student', cases, canTakeAnother: cases.length > 0 && cases.every((item) => item.report && item.report.verdict !== 'failed') && (await freeCases(env, group)).length > 0 }
}

async function teacherState(env: CanvasEnv): Promise<BugsTeacherState> {
	const db = portalDb(env)
	const [students, groups, cases, reports] = await Promise.all([
		db.prepare("SELECT id, name, group_id FROM users WHERE role = 'student' AND disabled = 0 ORDER BY name").all<{ id: string; name: string; group_id: string | null }>(),
		db.prepare('SELECT id, name FROM student_groups ORDER BY name').all<StudentGroup>(),
		db.prepare('SELECT user_id, case_number FROM bug_cases ORDER BY assigned_at, case_number').all<{ user_id: string; case_number: number }>(),
		db.prepare("SELECT user_id, case_number, json_extract(report_json, '$.title') AS title, updated_at, verdict FROM bug_reports").all<{ user_id: string; case_number: number; title: string; updated_at: number; verdict: BugVerdict | null }>(),
	])
	const summary = (userId: string, number: number): BugSummary => {
		const report = reports.results.find((row) => row.user_id === userId && row.case_number === number)
		return { number, status: bugStatus(report ?? null), title: report?.title ?? '', updatedAt: report?.updated_at ?? 0 }
	}
	return {
		role: 'teacher', groups: groups.results,
		students: students.results.map((student) => ({ id: student.id, name: student.name, groupId: student.group_id, cases: cases.results.filter((row) => row.user_id === student.id).map((row) => summary(student.id, row.case_number)) })),
		demos: DEMO_CASES.map((number) => ({ ...summary('teacher', number), complaint: BUG_COMPLAINTS[number] ?? '' })),
	}
}

async function ownsCase(session: AuthSession, env: CanvasEnv, number: number) {
	if (session.user.role === 'teacher') return DEMO_CASES.includes(number)
	return Boolean(await portalDb(env).prepare('SELECT 1 FROM bug_cases WHERE user_id = ? AND case_number = ?').bind(session.user.id, number).first())
}

/** The request as a draft, trimmed and inside the limits. Evidence comes back as ids only: what each file is, the server reads from its own rows. */
function readDraft(data: Record<string, unknown>): { draft: BugDraft; evidence: string[] } {
	const text = (value: unknown, max: number, line = false) => {
		if (typeof value !== 'string' || value.length > max) throw new PortalError(400, 'Revisa tu reporte: falta un campo o hay un texto demasiado largo.')
		const clean = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
		return (line ? clean.replace(/\s+/g, ' ') : clean).trim()
	}
	if (!Array.isArray(data.steps) || data.steps.length > STEPS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${STEPS_MAX} pasos.`)
	if (!Array.isArray(data.evidence) || data.evidence.length > IMAGES_MAX + VIDEOS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${IMAGES_MAX} capturas y un video.`)
	const evidence = data.evidence.map((item: unknown) => {
		const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : null
		if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new PortalError(400, 'Una evidencia no se subió bien. Quítala y súbela otra vez.')
		return id
	})
	const frequency = BUG_FREQUENCIES.find((value) => value === data.frequency) ?? ''
	return { evidence: [...new Set(evidence)], draft: { title: text(data.title, TITLE_MAX, true), actual: text(data.actual, TEXT_MAX), expected: text(data.expected, TEXT_MAX), steps: data.steps.map((step) => text(step, STEP_MAX, true)), unless: text(data.unless, TEXT_MAX), frequency, evidence: [] } }
}

async function saveReport(request: Request, session: AuthSession, env: CanvasEnv, number: number) {
	const db = portalDb(env), userId = session.user.id
	if (!await ownsCase(session, env, number)) throw new PortalError(404, 'Ese caso no es tuyo.')
	const { draft, evidence } = readDraft(await body(request, 32_000))
	const { results: files } = await db.prepare('SELECT id, kind, name, size FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).all<BugFile>()
	draft.evidence = evidence.map((id) => {
		const file = files.find((item) => item.id === id)
		if (!file) throw new PortalError(400, 'Una evidencia ya no está guardada. Quítala y súbela otra vez.')
		return { id: file.id, kind: file.kind, name: file.name, size: file.size }
	})
	if (draft.evidence.filter((file) => file.kind === 'image').length > IMAGES_MAX || draft.evidence.filter((file) => file.kind === 'video').length > VIDEOS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${IMAGES_MAX} capturas y un video.`)
	const problems = reportProblems(draft)
	if (problems.length) throw new PortalError(400, problems.map((problem) => problem.message).join(' '))
	const now = Date.now(), ids = draft.evidence.map((file) => file.id)
	// One transaction: the report goes in only while every file it shows is still there, and then the files the stored report
	// does not show go away. Two resends that cross cannot leave a report pointing at a capture the other one deleted.
	// Only files this request saw are cleaned: one uploaded from another tab meanwhile is not this resend's to judge.
	// A resend is a new report for Leo to follow, so the verdict on the old text goes. One he already repeated stays as it is.
	const [saved] = await db.batch([
		db.prepare(`INSERT INTO bug_reports (user_id, case_number, report_json, sent_at, updated_at)
			SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${ids.map(() => '?').join(',')})) = ?
			ON CONFLICT(user_id, case_number) DO UPDATE SET report_json = excluded.report_json, updated_at = excluded.updated_at, revision = revision + 1, verdict = NULL, note = ''
			WHERE verdict IS NOT 'repeated'`).bind(userId, number, JSON.stringify(draft), now, now, userId, number, ...ids, ids.length),
		db.prepare(`DELETE FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${files.map(() => '?').join(',')})
			AND EXISTS (SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?) AND id NOT IN (${SHOWN})`).bind(userId, number, ...files.map((file) => file.id), userId, number, userId, number),
	])
	const { results: kept } = await db.prepare('SELECT id FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).all<{ id: string }>()
	const gone = files.filter((file) => !kept.some((item) => item.id === file.id))
	if (gone.length) await env.TLDRAW_BUCKET.delete(gone.map((file) => fileKey(file.id)))
	const report = await readReport(env, userId, number)
	if (!saved.meta.changes) throw new PortalError(report?.verdict === 'repeated' ? 409 : 400, report?.verdict === 'repeated' ? 'Leo ya repitió este bug con tu reporte. Ya no hace falta corregirlo.' : 'Una evidencia ya no está guardada. Quítala y súbela otra vez.')
	return json({ report })
}

/** Takes back an upload the student removed from the form, so it stops counting against the case. A file the sent report still shows stays until a resend drops it. */
async function discard(session: AuthSession, env: CanvasEnv, id: string) {
	const db = portalDb(env)
	const file = await db.prepare('SELECT user_id, case_number FROM bug_files WHERE id = ?').bind(id).first<{ user_id: string; case_number: number }>()
	if (!file || file.user_id !== session.user.id) throw new PortalError(404, 'Este archivo no está disponible.')
	const removed = await db.prepare(`DELETE FROM bug_files WHERE id = ? AND id NOT IN (${SHOWN})`).bind(id, file.user_id, file.case_number).run()
	if (removed.meta.changes) await env.TLDRAW_BUCKET.delete(fileKey(id))
	return json({ ok: true })
}

async function readReport(env: CanvasEnv, userId: string, number: number) {
	const row = await portalDb(env).prepare(`${REPORT} WHERE r.user_id = ? AND r.case_number = ?`).bind(userId, number).first<ReportRow>()
	return row ? toReport(row) : null
}

async function upload(request: Request, session: AuthSession, env: CanvasEnv, number: number) {
	const db = portalDb(env), userId = session.user.id
	if (!await ownsCase(session, env, number)) throw new PortalError(404, 'Ese caso no es tuyo.')
	const mime = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
	const size = Number(request.headers.get('content-length'))
	if (!Number.isSafeInteger(size) || size <= 0 || !request.body) throw new PortalError(411, 'No pude leer el archivo. Inténtalo de nuevo.')
	const problem = evidenceProblem({ type: mime, size }, [])
	if (problem) throw new PortalError(BUG_IMAGE_TYPES.includes(mime) || BUG_VIDEO_TYPES.includes(mime) ? 413 : 415, problem)
	const waiting = await db.prepare('SELECT COUNT(*) AS count FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).first<{ count: number }>()
	if ((waiting?.count ?? 0) >= FILES_PER_CASE) throw new PortalError(409, 'Ya subiste muchos archivos a este caso. Envía tu reporte o quita alguno.')
	let name = 'archivo'
	try { name = Array.from(decodeURIComponent(request.headers.get('x-file-name') ?? '').replace(/[\x00-\x1f]/g, '')).slice(0, 160).join('') || name } catch { /* A name that does not decode keeps the default. */ }
	const kind = BUG_IMAGE_TYPES.includes(mime) ? 'image' : 'video', id = crypto.randomUUID()
	// The request body goes straight to the bucket, never whole into memory. Its first bytes are read back to check that the file is what it says.
	await env.TLDRAW_BUCKET.put(fileKey(id), request.body, { httpMetadata: { contentType: mime } })
	const start = await env.TLDRAW_BUCKET.get(fileKey(id), { range: { offset: 0, length: 512 } })
	if (!start || start.size !== size || start.size > (kind === 'image' ? BUG_IMAGE_BYTES : BUG_VIDEO_BYTES) || !hasExpectedFileSignature(new Uint8Array(await start.arrayBuffer()), mime)) {
		await env.TLDRAW_BUCKET.delete(fileKey(id))
		throw new PortalError(400, 'Ese archivo no se puede abrir como imagen o video. Guárdalo de nuevo y súbelo otra vez.')
	}
	await db.prepare('INSERT INTO bug_files (id, user_id, case_number, kind, mime, name, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, userId, number, kind, mime, name, size, Date.now()).run()
	return json({ id, kind, name, size } satisfies BugFile, 201)
}

async function download(request: Request, session: AuthSession, env: CanvasEnv, id: string) {
	const file = await portalDb(env).prepare('SELECT * FROM bug_files WHERE id = ?').bind(id).first<FileRow>()
	// Someone else's file answers like one that does not exist.
	if (!file || (file.user_id !== session.user.id && session.user.role !== 'teacher')) throw new PortalError(404, 'Este archivo no está disponible.')
	const headers = new Headers({ 'content-type': file.mime, 'cache-control': 'private, no-store', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" })
	const asked = request.headers.get('range'), range = asked ? parseByteRange(asked, file.size) : null
	if (asked && !range) { headers.set('content-range', `bytes */${file.size}`); return new Response(null, { status: 416, headers }) }
	const object = await env.TLDRAW_BUCKET.get(fileKey(id), range ? { range } : undefined)
	if (!object) throw new PortalError(404, 'Este archivo no está disponible.')
	if (range) headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`)
	headers.set('content-length', String(range?.length ?? file.size))
	return new Response(object.body, { status: range ? 206 : 200, headers })
}

async function setVerdict(request: Request, env: CanvasEnv, userId: string, number: number) {
	const data = await body(request)
	const verdict = data.verdict === null ? null : data.verdict === 'repeated' || data.verdict === 'failed' ? data.verdict : undefined
	if (verdict === undefined || typeof data.note !== 'string' || data.note.length > NOTE_MAX || !Number.isInteger(data.revision)) throw new PortalError(400, 'No pude guardar eso. Revisa la nota.')
	const saved = await portalDb(env).prepare('UPDATE bug_reports SET verdict = ?, note = ? WHERE user_id = ? AND case_number = ? AND revision = ?')
		.bind(verdict, data.note.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim(), userId, number, data.revision).run()
	if (!saved.meta.changes) throw new PortalError(409, 'Este reporte cambió mientras lo leías. Vuelve a abrirlo.')
	return json({ report: await readReport(env, userId, number) })
}

export async function handleBugsRequest(request: Request, session: AuthSession, env: CanvasEnv, path: string, method: string): Promise<Response> {
	const teacher = session.user.role === 'teacher'
	if (!teacher && !session.passCompleted) throw new PortalError(403, 'Termina tu bienvenida antes de continuar.')
	const route = path.slice('/api/portal/bugs'.length)
	if (route === '' && method === 'GET') return json(teacher ? await teacherState(env) : await studentState(session, env))
	if (route === '/cases' && method === 'POST' && !teacher) {
		const numbers = await caseNumbers(env, session.user.id)
		const { results } = await portalDb(env).prepare('SELECT case_number, verdict FROM bug_reports WHERE user_id = ?').bind(session.user.id).all<{ case_number: number; verdict: BugVerdict | null }>()
		if (!numbers.length || numbers.some((number) => !results.some((row) => row.case_number === number))) throw new PortalError(409, 'Primero envía el reporte del caso que tienes.')
		if (results.some((row) => row.verdict === 'failed')) throw new PortalError(409, 'Primero corrige el reporte que Leo no pudo repetir.')
		if (!await assign(env, session.user.id, session.groupId ?? '', numbers.length)) throw new PortalError(409, 'Ya no quedan casos libres.')
		return json(await studentState(session, env), 201)
	}
	const files = /^\/files(?:\/([a-f0-9-]{36}))?$/.exec(route)
	if (files?.[1] && method === 'GET') return download(request, session, env, files[1])
	if (files?.[1] && method === 'DELETE') return discard(session, env, files[1])
	if (files && !files[1] && method === 'POST') return upload(request, session, env, Number(new URL(request.url).searchParams.get('case')))
	const own = /^\/reports\/(\d{1,2})$/.exec(route)
	if (own && method === 'PUT') return saveReport(request, session, env, Number(own[1]))
	const report = /^\/reports\/(teacher|[a-f0-9-]{36})\/(\d{1,2})(\/verdict)?$/.exec(route)
	if (report) {
		const userId = report[1], number = Number(report[2])
		// A student reads only their own reports; anyone else's answers like one that does not exist.
		if (!teacher && userId !== session.user.id) throw new PortalError(404, 'Este reporte no está disponible.')
		if (!report[3] && method === 'GET') return json({ report: await readReport(env, userId, number) })
		if (report[3] && method === 'POST' && teacher) return setVerdict(request, env, userId, number)
	}
	return json({ error: 'No encontrado.' }, 404)
}
