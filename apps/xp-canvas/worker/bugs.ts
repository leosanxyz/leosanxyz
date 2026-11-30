import type { CanvasEnv } from './access'
import { hasExpectedFileSignature, parseByteRange } from './assetUploads'
import { portalDb, type AuthSession } from './portalAuth'
import { body, json, PortalError } from './portalHttp'
import type { StudentGroup } from '../shared/portal'
import {
	BUG_IMAGE_BYTES, BUG_IMAGE_TYPES, BUG_VIDEO_BYTES, BUG_VIDEO_TYPES, FILES_PER_CASE, IMAGES_MAX, OWN_CASE, STEP_MAX, STEPS_MAX, TEXT_MAX, TIMES_MAX, TITLE_MAX, VIDEOS_MAX,
	evidenceProblem, reportProblems, type BugDraft, type BugFile, type BugReport, type BugsStudentState, type BugsTeacherState,
} from '../shared/bugs'

type ReportRow = { user_id: string; report_json: string; sent_at: number; updated_at: number; name: string; username: string }
type FileRow = BugFile & { user_id: string; case_number: number; mime: string }

const fileKey = (id: string) => `bugs/${id}`
/** The ids of the files a stored report shows; binds the report's user and case. */
const SHOWN = "SELECT json_extract(shown.value, '$.id') FROM bug_reports report, json_each(report.report_json, '$.evidence') shown WHERE report.user_id = ? AND report.case_number = ?"

async function readReport(env: CanvasEnv, userId: string): Promise<BugReport | null> {
	const row = await portalDb(env).prepare('SELECT r.*, u.name, u.username FROM bug_reports r JOIN users u ON u.id = r.user_id WHERE r.user_id = ? AND r.case_number = ?').bind(userId, OWN_CASE).first<ReportRow>()
	return row ? { ...JSON.parse(row.report_json) as BugDraft & { times: number }, userId: row.user_id, author: row.name, username: row.username, sentAt: row.sent_at, updatedAt: row.updated_at } : null
}

async function teacherState(env: CanvasEnv): Promise<BugsTeacherState> {
	const db = portalDb(env)
	const [students, groups, reports] = await Promise.all([
		db.prepare("SELECT id, name, username, group_id FROM users WHERE role = 'student' AND disabled = 0 ORDER BY name").all<{ id: string; name: string; username: string; group_id: string | null }>(),
		db.prepare('SELECT id, name FROM student_groups ORDER BY name').all<StudentGroup>(),
		db.prepare("SELECT user_id, json_extract(report_json, '$.title') AS title, json_array_length(report_json, '$.evidence') AS files, updated_at FROM bug_reports WHERE case_number = ?").bind(OWN_CASE).all<{ user_id: string; title: string; files: number; updated_at: number }>(),
	])
	return {
		role: 'teacher', groups: groups.results,
		students: students.results.map((student) => {
			const report = reports.results.find((row) => row.user_id === student.id)
			return { id: student.id, name: student.name, username: student.username, groupId: student.group_id, report: report ? { title: report.title, files: report.files, updatedAt: report.updated_at } : null }
		}),
	}
}

/** The request as a draft, trimmed and inside the limits. Evidence comes back as ids only: what each file is, the server reads from its own rows. */
function readDraft(data: Record<string, unknown>): { draft: BugDraft; evidence: string[] } {
	const text = (value: unknown, max: number, line = false) => {
		if (typeof value !== 'string' || value.length > max) throw new PortalError(400, 'Revisa tu reporte: falta un campo o hay un texto demasiado largo.')
		const clean = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
		return (line ? clean.replace(/\s+/g, ' ') : clean).trim()
	}
	if (!Array.isArray(data.steps) || data.steps.length > STEPS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${STEPS_MAX} pasos.`)
	if (!Array.isArray(data.evidence) || data.evidence.length > IMAGES_MAX + VIDEOS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${IMAGES_MAX} capturas y ${VIDEOS_MAX} videos.`)
	const evidence = data.evidence.map((item: unknown) => {
		const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : null
		if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new PortalError(400, 'Una evidencia no se subió bien. Quítala y súbela otra vez.')
		return id
	})
	const times = Number.isInteger(data.times) && (data.times as number) >= 1 && (data.times as number) <= TIMES_MAX ? data.times as number : ''
	return { evidence: [...new Set(evidence)], draft: { title: text(data.title, TITLE_MAX, true), actual: text(data.actual, TEXT_MAX), expected: text(data.expected, TEXT_MAX), steps: data.steps.map((step) => text(step, STEP_MAX, true)), unless: text(data.unless, TEXT_MAX), times, evidence: [] } }
}

async function saveReport(request: Request, session: AuthSession, env: CanvasEnv) {
	const db = portalDb(env), userId = session.user.id, number = OWN_CASE
	const { draft, evidence } = readDraft(await body(request, 32_000))
	const { results: files } = await db.prepare('SELECT id, kind, name, size FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).all<BugFile>()
	draft.evidence = evidence.map((id) => {
		const file = files.find((item) => item.id === id)
		if (!file) throw new PortalError(400, 'Una evidencia ya no está guardada. Quítala y súbela otra vez.')
		return { id: file.id, kind: file.kind, name: file.name, size: file.size }
	})
	if (draft.evidence.filter((file) => file.kind === 'image').length > IMAGES_MAX || draft.evidence.filter((file) => file.kind === 'video').length > VIDEOS_MAX) throw new PortalError(400, `Un reporte lleva hasta ${IMAGES_MAX} capturas y ${VIDEOS_MAX} videos.`)
	const problems = reportProblems(draft)
	if (problems.length) throw new PortalError(400, problems.map((problem) => problem.message).join(' '))
	const now = Date.now(), ids = draft.evidence.map((file) => file.id)
	// One transaction: the report goes in only while every file it shows is still there, and then the files the stored report
	// does not show go away. Two saves that cross cannot leave a report pointing at a capture the other one deleted.
	// Only files this request saw are cleaned: one uploaded from another tab meanwhile is not this save's to judge.
	const [saved] = await db.batch([
		db.prepare(`INSERT INTO bug_reports (user_id, case_number, report_json, sent_at, updated_at)
			SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${ids.map(() => '?').join(',')})) = ?
			ON CONFLICT(user_id, case_number) DO UPDATE SET report_json = excluded.report_json, updated_at = excluded.updated_at, revision = revision + 1`).bind(userId, number, JSON.stringify(draft), now, now, userId, number, ...ids, ids.length),
		db.prepare(`DELETE FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${files.map(() => '?').join(',')})
			AND EXISTS (SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?) AND id NOT IN (${SHOWN})`).bind(userId, number, ...files.map((file) => file.id), userId, number, userId, number),
	])
	const { results: kept } = await db.prepare('SELECT id FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).all<{ id: string }>()
	const gone = files.filter((file) => !kept.some((item) => item.id === file.id))
	if (gone.length) await env.TLDRAW_BUCKET.delete(gone.map((file) => fileKey(file.id)))
	if (!saved.meta.changes) throw new PortalError(400, 'Una evidencia ya no está guardada. Quítala y súbela otra vez.')
	return json({ report: await readReport(env, userId) })
}

/** Takes back an upload the student removed from the form, so it stops counting against the report. A file the saved report still shows stays until a new save drops it. */
async function discard(session: AuthSession, env: CanvasEnv, id: string) {
	const db = portalDb(env)
	const file = await db.prepare('SELECT user_id, case_number FROM bug_files WHERE id = ?').bind(id).first<{ user_id: string; case_number: number }>()
	if (!file || file.user_id !== session.user.id) throw new PortalError(404, 'Este archivo no está disponible.')
	const removed = await db.prepare(`DELETE FROM bug_files WHERE id = ? AND id NOT IN (${SHOWN})`).bind(id, file.user_id, file.case_number).run()
	if (removed.meta.changes) await env.TLDRAW_BUCKET.delete(fileKey(id))
	return json({ ok: true })
}

async function upload(request: Request, session: AuthSession, env: CanvasEnv) {
	const db = portalDb(env), userId = session.user.id, number = OWN_CASE
	const mime = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
	const size = Number(request.headers.get('content-length'))
	if (!Number.isSafeInteger(size) || size <= 0 || !request.body) throw new PortalError(411, 'No pude leer el archivo. Inténtalo de nuevo.')
	const problem = evidenceProblem({ type: mime, size }, [])
	if (problem) throw new PortalError(BUG_IMAGE_TYPES.includes(mime) || BUG_VIDEO_TYPES.includes(mime) ? 413 : 415, problem)
	const waiting = await db.prepare('SELECT COUNT(*) AS count FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, number).first<{ count: number }>()
	if ((waiting?.count ?? 0) >= FILES_PER_CASE) throw new PortalError(409, 'Ya subiste muchos archivos. Guarda tu reporte o quita alguno.')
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

/**
 * Each student keeps one report of a bug in their own game. Leo reads them all and can try the form, but saves none:
 * his row in `bug_reports` under case 1 is an example from the class-18 hunt and stays as it was.
 */
export async function handleBugsRequest(request: Request, session: AuthSession, env: CanvasEnv, path: string, method: string): Promise<Response> {
	const teacher = session.user.role === 'teacher'
	if (!teacher && !session.passCompleted) throw new PortalError(403, 'Termina tu bienvenida antes de continuar.')
	const route = path.slice('/api/portal/bugs'.length)
	if (route === '' && method === 'GET') return json(teacher ? await teacherState(env) : { role: 'student', report: await readReport(env, session.user.id) } satisfies BugsStudentState)
	const files = /^\/files(?:\/([a-f0-9-]{36}))?$/.exec(route)
	if (files?.[1] && method === 'GET') return download(request, session, env, files[1])
	if (files?.[1] && method === 'DELETE') return discard(session, env, files[1])
	if (files && !files[1] && method === 'POST') return upload(request, session, env)
	if (route === '/report' && method === 'PUT' && !teacher) return saveReport(request, session, env)
	const report = /^\/reports\/([a-f0-9-]{36})$/.exec(route)
	// A student reads only their own report; anyone else's answers like one that does not exist.
	if (report && method === 'GET' && (teacher || report[1] === session.user.id)) return json({ report: await readReport(env, report[1]) })
	if (report) throw new PortalError(404, 'Este reporte no está disponible.')
	return json({ error: 'No encontrado.' }, 404)
}
