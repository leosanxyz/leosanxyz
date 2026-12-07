import type { CanvasEnv } from './access'
import { hasExpectedFileSignature, parseByteRange } from './assetUploads'
import { portalDb, type AuthSession } from './portalAuth'
import { body, json, PortalError } from './portalHttp'
import type { StudentGroup } from '../shared/portal'
import {
	AFTER_MAX, BEFORE_MAX, EXAM_CASE, EXAM_IMAGE_BYTES, EXAM_IMAGE_TYPES, EXAM_VIDEO_BYTES, EXAM_VIDEO_TYPES,
	FILES_PER_EXAM, LINE_MAX, OBSERVATION_MAX, OBSERVATIONS_COUNT, PROMPT_MAX, ROUNDS_MAX, TEXT_MAX, URL_MAX,
	detectExamTrack, entregaProblems, examFileIds, examFileProblem, fichaProblems, parseGithubPrUrl,
	type ExamFile, type ExamFileSlot, type ExamRecord, type ExamRound, type ExamStored,
	type ExamStudentState, type ExamSummary, type ExamTeacherState, type ExamTrack,
	type PaEntrega, type PaFicha, type RpEntrega, type RpFicha,
} from '../shared/examen'

type ExamRow = { user_id: string; report_json: string; updated_at: number; name: string; username: string; group_name: string | null }
type FileRow = ExamFile & { user_id: string; case_number: number; mime: string }

const fileKey = (id: string) => `examen/${id}`

/** Every file id referenced by a student's stored exam (Step 1 Antes + Step 2 Primer mensaje and Después). */
const SHOWN_EXAM = `
	SELECT json_extract(shown.value, '$.id') FROM bug_reports report, json_each(COALESCE(json_extract(report.report_json, '$.ficha.before'), '[]')) shown WHERE report.user_id = ? AND report.case_number = ?
	UNION
	SELECT json_extract(shown.value, '$.id') FROM bug_reports report, json_each(COALESCE(json_extract(report.report_json, '$.entrega.firstPrompt'), '[]')) shown WHERE report.user_id = ? AND report.case_number = ?
	UNION
	SELECT json_extract(shown.value, '$.id') FROM bug_reports report, json_each(COALESCE(json_extract(report.report_json, '$.entrega.after'), '[]')) shown WHERE report.user_id = ? AND report.case_number = ?
`
const shownBinds = (userId: string) => [userId, EXAM_CASE, userId, EXAM_CASE, userId, EXAM_CASE] as const

async function readGroupName(env: CanvasEnv, groupId: string | null): Promise<string | null> {
	if (!groupId) return null
	const row = await portalDb(env).prepare('SELECT name FROM student_groups WHERE id = ?').bind(groupId).first<{ name: string }>()
	return row?.name ?? null
}

async function readExam(env: CanvasEnv, userId: string): Promise<ExamRecord | null> {
	const row = await portalDb(env).prepare(`
		SELECT r.user_id, r.report_json, r.updated_at, u.name, u.username, g.name AS group_name
		FROM bug_reports r
		JOIN users u ON u.id = r.user_id
		LEFT JOIN student_groups g ON g.id = u.group_id
		WHERE r.user_id = ? AND r.case_number = ?
	`).bind(userId, EXAM_CASE).first<ExamRow>()
	if (!row) return null
	const stored = JSON.parse(row.report_json) as ExamStored
	return { ...stored, userId: row.user_id, author: row.name, username: row.username, groupName: row.group_name, updatedAt: row.updated_at }
}

function summarize(row: { report_json: string; updated_at: number }): ExamSummary | null {
	try {
		const stored = JSON.parse(row.report_json) as ExamStored
		if ((stored.track !== 'rp' && stored.track !== 'pa') || typeof stored.fichaSealedAt !== 'number') return null
		return {
			track: stored.track,
			status: stored.entrega ? 'entrega' : 'ficha',
			fichaSealedAt: stored.fichaSealedAt,
			entregaSentAt: stored.entregaSentAt,
			updatedAt: row.updated_at,
			headline: stored.track === 'rp' ? stored.ficha.moment : stored.ficha.ticket,
			prUrl: stored.track === 'pa' && stored.entrega ? stored.entrega.prUrl : null,
			files: examFileIds(stored).length,
		}
	} catch { return null }
}

async function teacherState(env: CanvasEnv): Promise<ExamTeacherState> {
	const db = portalDb(env)
	const [students, groups, reports] = await Promise.all([
		db.prepare("SELECT id, name, username, group_id FROM users WHERE role = 'student' AND disabled = 0 ORDER BY name").all<{ id: string; name: string; username: string; group_id: string | null }>(),
		db.prepare('SELECT id, name FROM student_groups ORDER BY name').all<StudentGroup>(),
		db.prepare('SELECT user_id, report_json, updated_at FROM bug_reports WHERE case_number = ?').bind(EXAM_CASE).all<{ user_id: string; report_json: string; updated_at: number }>(),
	])
	const groupNames = new Map(groups.results.map((group) => [group.id, group.name]))
	const byUser = new Map(reports.results.map((row) => [row.user_id, summarize(row)]))
	return {
		role: 'teacher',
		groups: groups.results,
		students: students.results.map((student) => ({
			id: student.id,
			name: student.name,
			username: student.username,
			groupId: student.group_id,
			detectedTrack: detectExamTrack(student.group_id ? groupNames.get(student.group_id) : null),
			exam: byUser.get(student.id) ?? null,
		})),
	}
}

const cleanText = (value: unknown, max: number, line = false) => {
	if (typeof value !== 'string' || value.length > max) throw new PortalError(400, 'Revisa tu formulario: falta un campo o hay un texto demasiado largo.')
	const clean = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
	return (line ? clean.replace(/\s+/g, ' ') : clean).trim()
}

const readFileIds = (value: unknown, max: number): string[] => {
	if (!Array.isArray(value) || value.length > max) throw new PortalError(400, `Aquí caben hasta ${max} archivos.`)
	const ids = value.map((item: unknown) => {
		const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : null
		if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new PortalError(400, 'Un archivo no se subió bien. Quítalo y súbelo otra vez.')
		return id
	})
	return [...new Set(ids)]
}

const resolveFiles = (ids: string[], owned: ExamFile[], imagesOnly = false): ExamFile[] => ids.map((id) => {
	const file = owned.find((item) => item.id === id)
	if (!file) throw new PortalError(400, 'Un archivo ya no está guardado. Quítalo y súbelo otra vez.')
	if (imagesOnly && file.kind !== 'image') throw new PortalError(400, 'Tu primer mensaje solo acepta capturas de imagen.')
	return { id: file.id, kind: file.kind, name: file.name, size: file.size }
})

const readTuple = (value: unknown, expected: number, max: number): string[] => {
	if (!Array.isArray(value) || value.length !== expected) throw new PortalError(400, 'Revisa tu formulario: falta un campo.')
	return value.map((item) => cleanText(item, max, true))
}

async function saveFicha(request: Request, session: AuthSession, env: CanvasEnv) {
	const db = portalDb(env), userId = session.user.id
	const existing = await db.prepare('SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).first()
	if (existing) throw new PortalError(409, 'Tu ficha del Paso 1 ya está sellada y no se puede editar.')

	const data = await body(request, 32_000)
	const detected = detectExamTrack(await readGroupName(env, session.groupId))
	let track: ExamTrack
	if (detected) {
		if (data.track !== undefined && data.track !== detected) throw new PortalError(400, 'La materia elegida no corresponde a tu grupo.')
		track = detected
	} else {
		if (data.track !== 'rp' && data.track !== 'pa') throw new PortalError(400, 'Elige tu materia antes de sellar el Paso 1.')
		track = data.track
	}

	const rawFicha = data.ficha && typeof data.ficha === 'object' ? data.ficha as Record<string, unknown> : data
	const beforeIds = readFileIds(rawFicha.before, BEFORE_MAX)
	const { results: owned } = await db.prepare('SELECT id, kind, name, size FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).all<ExamFile>()
	const before = resolveFiles(beforeIds, owned)

	const ideas = readTuple(rawFicha.ideas, 3, LINE_MAX) as [string, string, string]
	const signals = readTuple(rawFicha.signals, 2, LINE_MAX) as [string, string]
	const choiceReason = cleanText(rawFicha.choiceReason, TEXT_MAX)
	const outOfScope = cleanText(rawFicha.outOfScope, LINE_MAX, true)

	let stored: ExamStored
	const now = Date.now()
	if (track === 'rp') {
		if (!Array.isArray(rawFicha.observations) || rawFicha.observations.length > OBSERVATIONS_COUNT) throw new PortalError(400, `Anota hasta ${OBSERVATIONS_COUNT} cosas que notas jugando.`)
		const observations = rawFicha.observations.map((item) => cleanText(item, OBSERVATION_MAX, true))
		const ficha: RpFicha = { observations, moment: cleanText(rawFicha.moment, LINE_MAX, true), ideas, choiceReason, signals, outOfScope, before }
		const problems = fichaProblems('rp', ficha)
		if (problems.length) throw new PortalError(400, problems.map((p) => p.message).join(' '))
		stored = { track: 'rp', ficha: { ...ficha, observations: observations.filter(Boolean) }, fichaSealedAt: now, entrega: null, entregaSentAt: null }
	} else {
		const ficha: PaFicha = { ticket: cleanText(rawFicha.ticket, LINE_MAX, true), ideas, choiceReason, signals, outOfScope, before }
		const problems = fichaProblems('pa', ficha)
		if (problems.length) throw new PortalError(400, problems.map((p) => p.message).join(' '))
		stored = { track: 'pa', ficha, fichaSealedAt: now, entrega: null, entregaSentAt: null }
	}

	// INSERT OR IGNORE guarantees a sealed Step 1 can never be overwritten even if two requests race.
	const [saved] = await db.batch([
		db.prepare(`INSERT OR IGNORE INTO bug_reports (user_id, case_number, report_json, sent_at, updated_at)
			SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${beforeIds.map(() => '?').join(',')})) = ?`)
			.bind(userId, EXAM_CASE, JSON.stringify(stored), now, now, userId, EXAM_CASE, ...beforeIds, beforeIds.length),
		db.prepare(`DELETE FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${owned.map(() => '?').join(',')})
			AND EXISTS (SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?) AND id NOT IN (${SHOWN_EXAM})`)
			.bind(userId, EXAM_CASE, ...owned.map((file) => file.id), userId, EXAM_CASE, ...shownBinds(userId)),
	])
	const { results: kept } = await db.prepare('SELECT id FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).all<{ id: string }>()
	const gone = owned.filter((file) => !kept.some((item) => item.id === file.id))
	if (gone.length) await env.TLDRAW_BUCKET.delete(gone.map((file) => fileKey(file.id)))
	if (!saved.meta.changes) {
		if (await db.prepare('SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).first()) {
			throw new PortalError(409, 'Tu ficha del Paso 1 ya está sellada y no se puede editar.')
		}
		throw new PortalError(400, 'Un archivo de Antes ya no está guardado. Quítalo y súbelo otra vez.')
	}
	return json({ exam: await readExam(env, userId) })
}

async function saveEntrega(request: Request, session: AuthSession, env: CanvasEnv) {
	const db = portalDb(env), userId = session.user.id
	const row = await db.prepare('SELECT report_json FROM bug_reports WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).first<{ report_json: string }>()
	if (!row) throw new PortalError(409, 'Primero sella tu ficha previa del Paso 1.')
	const stored = JSON.parse(row.report_json) as ExamStored
	if (typeof stored.fichaSealedAt !== 'number') throw new PortalError(409, 'Primero sella tu ficha previa del Paso 1.')

	const data = await body(request, 48_000)
	const rawEntrega = data.entrega && typeof data.entrega === 'object' ? data.entrega as Record<string, unknown> : data
	const firstPromptIds = readFileIds(rawEntrega.firstPrompt, PROMPT_MAX)
	const afterIds = readFileIds(rawEntrega.after, AFTER_MAX)
	const { results: owned } = await db.prepare('SELECT id, kind, name, size FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).all<ExamFile>()
	const firstPrompt = resolveFiles(firstPromptIds, owned, true)
	const after = resolveFiles(afterIds, owned)

	const now = Date.now()
	let next: ExamStored
	if (stored.track === 'rp') {
		if (!Array.isArray(rawEntrega.rounds) || rawEntrega.rounds.length > ROUNDS_MAX) throw new PortalError(400, `Tu bitácora acepta hasta ${ROUNDS_MAX} rondas.`)
		const rounds: ExamRound[] = rawEntrega.rounds.map((item: unknown) => {
			if (!item || typeof item !== 'object') throw new PortalError(400, 'Revisa las rondas de tu bitácora.')
			const entry = item as Record<string, unknown>
			return { asked: cleanText(entry.asked, LINE_MAX, true), saw: cleanText(entry.saw, LINE_MAX, true), adjusted: cleanText(entry.adjusted, LINE_MAX, true) }
		})
		const draft: RpEntrega = { firstPrompt, rounds, after }
		const problems = entregaProblems('rp', draft)
		if (problems.length) throw new PortalError(400, problems.map((p) => p.message).join(' '))
		const cleanRounds = rounds.filter((round) => round.asked && round.saw && round.adjusted)
		next = { track: 'rp', ficha: stored.ficha, fichaSealedAt: stored.fichaSealedAt, entrega: { firstPrompt, rounds: cleanRounds, after }, entregaSentAt: stored.entregaSentAt ?? now }
	} else {
		const careLine = cleanText(rawEntrega.careLine, TEXT_MAX)
		const prUrlRaw = cleanText(rawEntrega.prUrl, URL_MAX, true)
		const draft: PaEntrega = { firstPrompt, careLine, after, prUrl: prUrlRaw }
		const problems = entregaProblems('pa', draft)
		if (problems.length) throw new PortalError(400, problems.map((p) => p.message).join(' '))
		const pr = parseGithubPrUrl(prUrlRaw)!
		next = { track: 'pa', ficha: stored.ficha, fichaSealedAt: stored.fichaSealedAt, entrega: { firstPrompt, careLine, after, prUrl: pr.url }, entregaSentAt: stored.entregaSentAt ?? now }
	}

	const allIds = examFileIds(next)
	const [saved] = await db.batch([
		db.prepare(`UPDATE bug_reports SET report_json = ?, updated_at = ?, revision = revision + 1
			WHERE user_id = ? AND case_number = ?
			AND (SELECT COUNT(*) FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${allIds.map(() => '?').join(',')})) = ?`)
			.bind(JSON.stringify(next), now, userId, EXAM_CASE, userId, EXAM_CASE, ...allIds, allIds.length),
		db.prepare(`DELETE FROM bug_files WHERE user_id = ? AND case_number = ? AND id IN (${owned.map(() => '?').join(',')})
			AND EXISTS (SELECT 1 FROM bug_reports WHERE user_id = ? AND case_number = ?) AND id NOT IN (${SHOWN_EXAM})`)
			.bind(userId, EXAM_CASE, ...owned.map((file) => file.id), userId, EXAM_CASE, ...shownBinds(userId)),
	])
	const { results: kept } = await db.prepare('SELECT id FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).all<{ id: string }>()
	const gone = owned.filter((file) => !kept.some((item) => item.id === file.id))
	if (gone.length) await env.TLDRAW_BUCKET.delete(gone.map((file) => fileKey(file.id)))
	if (!saved.meta.changes) throw new PortalError(400, 'Un archivo ya no está guardado. Quítalo y súbelo otra vez.')
	return json({ exam: await readExam(env, userId) })
}

async function discard(session: AuthSession, env: CanvasEnv, id: string) {
	const db = portalDb(env)
	const file = await db.prepare('SELECT user_id, case_number FROM bug_files WHERE id = ? AND case_number = ?').bind(id, EXAM_CASE).first<{ user_id: string; case_number: number }>()
	if (!file || file.user_id !== session.user.id) throw new PortalError(404, 'Este archivo no está disponible.')
	const removed = await db.prepare(`DELETE FROM bug_files WHERE id = ? AND case_number = ? AND id NOT IN (${SHOWN_EXAM})`).bind(id, EXAM_CASE, ...shownBinds(file.user_id)).run()
	if (removed.meta.changes) await env.TLDRAW_BUCKET.delete(fileKey(id))
	return json({ ok: true })
}

async function upload(request: Request, session: AuthSession, env: CanvasEnv) {
	const db = portalDb(env), userId = session.user.id
	const mime = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
	const size = Number(request.headers.get('content-length'))
	if (!Number.isSafeInteger(size) || size <= 0 || !request.body) throw new PortalError(411, 'No pude leer el archivo. Inténtalo de nuevo.')
	const rawSlot = request.headers.get('x-exam-slot')
	const slot: ExamFileSlot = rawSlot === 'firstPrompt' || rawSlot === 'after' ? rawSlot : 'before'
	const problem = examFileProblem({ type: mime, size }, slot, [])
	if (problem) {
		const knownType = EXAM_IMAGE_TYPES.includes(mime) || EXAM_VIDEO_TYPES.includes(mime)
		const tooLarge = (EXAM_IMAGE_TYPES.includes(mime) && size > EXAM_IMAGE_BYTES) || (EXAM_VIDEO_TYPES.includes(mime) && size > EXAM_VIDEO_BYTES)
		throw new PortalError(knownType && tooLarge ? 413 : 415, problem)
	}
	const waiting = await db.prepare('SELECT COUNT(*) AS count FROM bug_files WHERE user_id = ? AND case_number = ?').bind(userId, EXAM_CASE).first<{ count: number }>()
	if ((waiting?.count ?? 0) >= FILES_PER_EXAM) throw new PortalError(409, 'Ya subiste muchos archivos. Guarda tu entrega o quita alguno.')
	let name = 'archivo'
	try { name = Array.from(decodeURIComponent(request.headers.get('x-file-name') ?? '').replace(/[\x00-\x1f]/g, '')).slice(0, 160).join('') || name } catch { /* Invalid encoding keeps default name. */ }
	const kind = EXAM_IMAGE_TYPES.includes(mime) ? 'image' : 'video', id = crypto.randomUUID()
	await env.TLDRAW_BUCKET.put(fileKey(id), request.body, { httpMetadata: { contentType: mime } })
	const start = await env.TLDRAW_BUCKET.get(fileKey(id), { range: { offset: 0, length: 512 } })
	if (!start || start.size !== size || start.size > (kind === 'image' ? EXAM_IMAGE_BYTES : EXAM_VIDEO_BYTES) || !hasExpectedFileSignature(new Uint8Array(await start.arrayBuffer()), mime)) {
		await env.TLDRAW_BUCKET.delete(fileKey(id))
		throw new PortalError(400, 'Ese archivo no se puede abrir como imagen o video. Guárdalo de nuevo y súbelo otra vez.')
	}
	await db.prepare('INSERT INTO bug_files (id, user_id, case_number, kind, mime, name, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, userId, EXAM_CASE, kind, mime, name, size, Date.now()).run()
	return json({ id, kind, name, size } satisfies ExamFile, 201)
}

async function download(request: Request, session: AuthSession, env: CanvasEnv, id: string) {
	const file = await portalDb(env).prepare('SELECT * FROM bug_files WHERE id = ? AND case_number = ?').bind(id, EXAM_CASE).first<FileRow>()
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
 * `/api/portal/examen`: two-step final exam under `case_number = 2`.
 * Leo reads all deliveries and can preview both forms, but never writes to `bug_reports` for case 2.
 */
export async function handleExamenRequest(request: Request, session: AuthSession, env: CanvasEnv, path: string, method: string): Promise<Response> {
	const teacher = session.user.role === 'teacher'
	if (!teacher && !session.passCompleted) throw new PortalError(403, 'Termina tu bienvenida antes de continuar.')
	const route = path.slice('/api/portal/examen'.length)
	if (route === '' && method === 'GET') {
		if (teacher) return json(await teacherState(env))
		const [groupName, exam] = await Promise.all([readGroupName(env, session.groupId), readExam(env, session.user.id)])
		return json({ role: 'student', detectedTrack: detectExamTrack(groupName), groupName, exam } satisfies ExamStudentState)
	}
	const files = /^\/files(?:\/([a-f0-9-]{36}))?$/.exec(route)
	if (files?.[1] && method === 'GET') return download(request, session, env, files[1])
	if (files?.[1] && method === 'DELETE') return discard(session, env, files[1])
	if (files && !files[1] && method === 'POST') return upload(request, session, env)
	if (route === '/ficha' && method === 'PUT' && !teacher) return saveFicha(request, session, env)
	if (route === '/entrega' && method === 'PUT' && !teacher) return saveEntrega(request, session, env)
	const delivery = /^\/entregas\/([a-f0-9-]{36})$/.exec(route)
	if (delivery && method === 'GET' && (teacher || delivery[1] === session.user.id)) return json({ exam: await readExam(env, delivery[1]) })
	if (delivery) throw new PortalError(404, 'Esta entrega no está disponible.')
	return json({ error: 'No encontrado.' }, 404)
}
