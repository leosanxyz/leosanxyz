import { MAX_FILE_BYTES, MAX_IMAGE_BYTES } from './resources'
import type { StudentGroup } from './portal'

// The game hands out bugs by number (`/caso 7`). These ranges are fixed with the game: do not change them here alone.
export const DEMO_CASES = [1, 2, 3]
export const FIRST_STUDENT_CASE = 4, LAST_STUDENT_CASE = 20

export const TITLE_MAX = 120, TEXT_MAX = 1000, STEP_MAX = 300, STEPS_MAX = 20, NOTE_MAX = 500
export const IMAGES_MAX = 6, VIDEOS_MAX = 1
/** Uploads waiting on one case, sent or not, so an abandoned form cannot fill the bucket. */
export const FILES_PER_CASE = 12
export const BUG_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const BUG_VIDEO_TYPES = ['video/mp4', 'video/webm']
export const BUG_IMAGE_BYTES = MAX_IMAGE_BYTES, BUG_VIDEO_BYTES = MAX_FILE_BYTES

export const BUG_FREQUENCIES = ['always', 'sometimes', 'once'] as const
export type BugFrequency = typeof BUG_FREQUENCIES[number]
export const FREQUENCY_LABEL: Record<BugFrequency, string> = { always: 'Siempre', sometimes: 'A veces', once: 'Solo una vez' }

export type BugVerdict = 'repeated' | 'failed'
export type BugStatus = 'none' | 'sent' | BugVerdict
export interface BugFile { id: string; kind: 'image' | 'video'; name: string; size: number }

/** What the form holds. `frequency` is empty until the student chooses one. */
export interface BugDraft {
	title: string
	actual: string
	expected: string
	steps: string[]
	unless: string
	frequency: BugFrequency | ''
	evidence: BugFile[]
}
export interface BugReport extends BugDraft {
	userId: string
	author: string
	caseNumber: number
	/** What a player said about this case. The server adds it; it is never part of what a student sends. */
	complaint: string
	frequency: BugFrequency
	sentAt: number
	updatedAt: number
	/** Changes with every resend. A verdict names the revision it judged, so it never lands on a report Leo did not read. */
	revision: number
	verdict: BugVerdict | null
	note: string
}

export interface BugCase { number: number; complaint: string; report: BugReport | null }
export interface BugSummary { number: number; status: BugStatus; title: string; updatedAt: number }
export interface BugsStudentState { role: 'student'; cases: BugCase[]; canTakeAnother: boolean }
export interface BugsTeacherState {
	role: 'teacher'
	groups: StudentGroup[]
	students: { id: string; name: string; groupId: string | null; cases: BugSummary[] }[]
	demos: (BugSummary & { complaint: string })[]
}
export type BugsState = BugsStudentState | BugsTeacherState

export const emptyDraft = (): BugDraft => ({ title: '', actual: '', expected: '', steps: ['', ''], unless: '', frequency: '', evidence: [] })
export const bugStatus = (report: Pick<BugReport, 'verdict'> | null): BugStatus => report ? report.verdict ?? 'sent' : 'none'

export type BugField = 'title' | 'actual' | 'expected' | 'steps' | 'unless' | 'frequency' | 'evidence'
export interface BugProblem { field: BugField; step?: number; message: string }

const short = (text: string, least: number) => text.trim().length < least

/** What is missing before a report can be sent, in the order of the form. Client and server run the same check. */
export function reportProblems(draft: BugDraft): BugProblem[] {
	const problems: BugProblem[] = []
	const title = draft.title.trim()
	if (!title) problems.push({ field: 'title', message: 'Ponle un título a tu reporte.' })
	else if (title.length < 5) problems.push({ field: 'title', message: 'El título está muy corto. Di cuál es el bug en una línea.' })
	if (short(draft.actual, 10)) problems.push({ field: 'actual', message: draft.actual.trim() ? 'Cuenta qué pasa con más detalle.' : 'Cuenta qué pasa.' })
	if (short(draft.expected, 10)) problems.push({ field: 'expected', message: draft.expected.trim() ? 'Di con más detalle qué debería pasar.' : 'Di qué debería pasar.' })
	const empty = draft.steps.findIndex((step) => !step.trim())
	if (draft.steps.filter((step) => step.trim()).length < 2) problems.push({ field: 'steps', step: Math.max(empty, 0), message: 'Escribe al menos dos pasos para repetirlo.' })
	else if (empty !== -1) problems.push({ field: 'steps', step: empty, message: `El paso ${empty + 1} está vacío. Escríbelo o quítalo.` })
	if (short(draft.unless, 10)) problems.push({ field: 'unless', message: draft.unless.trim() ? 'Cuenta con más detalle cuándo no pasa.' : 'Cuenta algo parecido que sí funciona bien.' })
	if (!draft.frequency) problems.push({ field: 'frequency', message: 'Elige cada cuánto pasa.' })
	if (!draft.evidence.some((file) => file.kind === 'image')) problems.push({ field: 'evidence', message: 'Sube al menos una captura.' })
	return problems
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
		return evidence.some((item) => item.kind === 'video') ? 'Ya tienes un video. Quítalo para subir otro.' : null
	}
	return 'Ese archivo no sirve aquí. Sube capturas PNG o JPG, o un video MP4 o WebM.'
}
