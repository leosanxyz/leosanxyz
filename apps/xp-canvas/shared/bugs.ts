import { MAX_FILE_BYTES, MAX_IMAGE_BYTES } from './resources'
import type { StudentGroup } from './portal'

/**
 * Where each student's report of their own game lives in `bug_reports`, whose `case_number` must be 1 to 20.
 * In the class-18 hunt, 1 to 3 were Leo's examples and students only ever held 4 to 20;
 * 1 holds class-23 reports and 2 holds `/examen`, so 3 is free for every student.
 */
export const OWN_CASE = 3

export const TITLE_MAX = 120, TEXT_MAX = 1000, STEP_MAX = 300, STEPS_MAX = 20, TIMES_MAX = 999
export const IMAGES_MAX = 6, VIDEOS_MAX = 2
/** Uploads waiting on one report, sent or not, so an abandoned form cannot fill the bucket. */
export const FILES_PER_CASE = 12
export const BUG_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const BUG_VIDEO_TYPES = ['video/mp4', 'video/webm']
export const BUG_IMAGE_BYTES = MAX_IMAGE_BYTES, BUG_VIDEO_BYTES = MAX_FILE_BYTES

export const CODEX_LINE = 'Encontré este bug en mi juego. Arréglalo sin cambiar nada más y sin leer bug-secreto.txt. Si te falta algo para entenderlo, pregúntame antes de tocar el juego.'

export interface BugFile { id: string; kind: 'image' | 'video'; name: string; size: number }

/** What the form holds. `times` is empty until the student writes a number. */
export interface BugDraft {
	title: string
	actual: string
	expected: string
	steps: string[]
	unless: string
	times: number | ''
	evidence: BugFile[]
}
export interface BugReport extends BugDraft {
	userId: string
	author: string
	username: string
	times: number
	sentAt: number
	updatedAt: number
}

export interface BugSummary { title: string; updatedAt: number; files: number }
export interface BugsStudentState { role: 'student'; report: BugReport | null }
export interface BugsTeacherState {
	role: 'teacher'
	groups: StudentGroup[]
	students: { id: string; name: string; username: string; groupId: string | null; report: BugSummary | null }[]
}
export type BugsState = BugsStudentState | BugsTeacherState

export const emptyDraft = (): BugDraft => ({ title: '', actual: '', expected: '', steps: ['', ''], unless: '', times: '', evidence: [] })
export const hasContent = (draft: BugDraft) => [draft.title, draft.actual, draft.expected, draft.unless, ...draft.steps].some((text) => text.trim()) || draft.times !== '' || draft.evidence.length > 0

export type BugField = 'title' | 'actual' | 'expected' | 'steps' | 'unless' | 'times' | 'evidence'
export interface BugProblem { field: BugField; step?: number; message: string }

const short = (text: string, least: number) => text.trim().length < least

/** What is missing before a report can be saved, in the order of the form. Client and server run the same check. */
export function reportProblems(draft: BugDraft): BugProblem[] {
	const problems: BugProblem[] = []
	const title = draft.title.trim()
	if (!title) problems.push({ field: 'title', message: 'Ponle un título a tu reporte.' })
	else if (title.length < 5) problems.push({ field: 'title', message: 'El título está muy corto. Di cuál es el bug en una línea.' })
	if (short(draft.actual, 10)) problems.push({ field: 'actual', message: draft.actual.trim() ? 'Cuenta qué pasa con más detalle.' : 'Cuenta qué pasa.' })
	if (short(draft.expected, 10)) problems.push({ field: 'expected', message: draft.expected.trim() ? 'Di con más detalle qué debería pasar.' : 'Di qué debería pasar.' })
	const empty = draft.steps.findIndex((step) => !step.trim())
	if (draft.steps.filter((step) => step.trim()).length < 2) problems.push({ field: 'steps', step: Math.max(empty, 0), message: 'Escribe al menos dos pasos desde que abres el juego.' })
	else if (empty !== -1) problems.push({ field: 'steps', step: empty, message: `El paso ${empty + 1} está vacío. Escríbelo o quítalo.` })
	if (short(draft.unless, 10)) problems.push({ field: 'unless', message: draft.unless.trim() ? 'Cuenta con más detalle cuándo no pasa.' : 'Cuenta cuándo no pasa.' })
	if (!Number.isInteger(draft.times) || (draft.times as number) < 1 || (draft.times as number) > TIMES_MAX) problems.push({ field: 'times', message: 'Di cuántas veces seguidas lo hiciste pasar.' })
	if (!draft.evidence.some((file) => file.kind === 'image')) problems.push({ field: 'evidence', message: 'Sube al menos una captura.' })
	return problems
}

/** The report as text for Codex, with the line that keeps it from touching anything else. Empty fields are left out. */
export function codexText(draft: BugDraft) {
	const steps = draft.steps.map((step) => step.trim()).filter(Boolean)
	const parts = [
		CODEX_LINE,
		draft.title.trim() && `Bug: ${draft.title.trim()}`,
		draft.actual.trim() && `Qué pasa:\n${draft.actual.trim()}`,
		draft.expected.trim() && `Qué debería pasar:\n${draft.expected.trim()}`,
		steps.length > 0 && `Pasos desde que abres el juego:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`,
		draft.unless.trim() && `Cuándo NO pasa:\n${draft.unless.trim()}`,
		draft.times !== '' && (draft.times === 1 ? 'Lo hice pasar 1 vez.' : `Lo hice pasar ${draft.times} veces seguidas.`),
	]
	return parts.filter(Boolean).join('\n\n')
}

/** Why a file cannot be evidence, or `null`. The server repeats the size and type checks and also reads the file's first bytes. */
export function evidenceProblem(file: { type: string; size: number }, evidence: BugFile[]): string | null {
	const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))
	if (BUG_IMAGE_TYPES.includes(file.type)) {
		if (file.size > BUG_IMAGE_BYTES) return `Esa captura pesa ${megabytes(file.size)} MB. El límite es ${megabytes(BUG_IMAGE_BYTES)} MB.`
		return evidence.filter((item) => item.kind === 'image').length >= IMAGES_MAX ? `Ya tienes ${IMAGES_MAX} capturas. Quita una para subir otra.` : null
	}
	if (BUG_VIDEO_TYPES.includes(file.type)) {
		if (file.size > BUG_VIDEO_BYTES) return `Ese video pesa ${megabytes(file.size)} MB. El límite es ${megabytes(BUG_VIDEO_BYTES)} MB: graba menos tiempo o sube capturas.`
		return evidence.filter((item) => item.kind === 'video').length >= VIDEOS_MAX ? `Ya tienes ${VIDEOS_MAX} videos. Quita uno para subir otro.` : null
	}
	return 'Ese archivo no sirve aquí. Sube capturas PNG o JPG, o un video MP4 o WebM.'
}
