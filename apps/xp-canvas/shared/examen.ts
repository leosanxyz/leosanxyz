import { MAX_FILE_BYTES, MAX_IMAGE_BYTES } from './resources'
import type { StudentGroup } from './portal'

/**
 * Each student's final exam lives in `bug_reports` and `bug_files` under `case_number = 2`, without a new D1 migration.
 * `/bugs` owns case 1 and the class-18 hunt only assigned cases 4 to 20 to students, so case 2 is free for every student.
 * The teacher never writes to `bug_reports` for case 2, leaving Leo's historical example untouched.
 */
export const EXAM_CASE = 2

export const OBSERVATIONS_COUNT = 5, OBSERVATIONS_MIN = 3, OBSERVATION_MAX = 240
export const LINE_MAX = 240, TEXT_MAX = 1500, URL_MAX = 300
export const ROUNDS_START = 3, ROUNDS_MAX = 15
export const BEFORE_MAX = 2, PROMPT_MAX = 2, AFTER_MAX = 2
/** Uploads waiting on one exam, so a student can attach Antes, Primer mensaje and Después without hitting the cap. */
export const FILES_PER_EXAM = 20
export const EXAM_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const EXAM_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
export const EXAM_IMAGE_BYTES = MAX_IMAGE_BYTES, EXAM_VIDEO_BYTES = MAX_FILE_BYTES

export type ExamTrack = 'rp' | 'pa'
export type ExamFileSlot = 'before' | 'firstPrompt' | 'after'

export interface ExamFile { id: string; kind: 'image' | 'video'; name: string; size: number }
export interface ExamRound { asked: string; saw: string; adjusted: string }

export interface RpFicha {
	observations: string[]
	moment: string
	ideas: [string, string, string]
	choiceReason: string
	signals: [string, string]
	outOfScope: string
	before: ExamFile[]
}

export interface PaFicha {
	ticket: string
	ideas: [string, string, string]
	choiceReason: string
	signals: [string, string]
	outOfScope: string
	before: ExamFile[]
}

export interface RpEntrega {
	firstPrompt: ExamFile[]
	rounds: ExamRound[]
	after: ExamFile[]
}

export interface PaEntrega {
	firstPrompt: ExamFile[]
	careLine: string
	after: ExamFile[]
	prUrl: string
}

export type ExamFicha = RpFicha | PaFicha
export type ExamEntrega = RpEntrega | PaEntrega

export type ExamStored =
	| { track: 'rp'; ficha: RpFicha; fichaSealedAt: number; entrega: RpEntrega | null; entregaSentAt: number | null }
	| { track: 'pa'; ficha: PaFicha; fichaSealedAt: number; entrega: PaEntrega | null; entregaSentAt: number | null }

export type ExamRecord = ExamStored & {
	userId: string
	author: string
	username: string
	groupName: string | null
	updatedAt: number
}

export interface ExamSummary {
	track: ExamTrack
	status: 'ficha' | 'entrega'
	fichaSealedAt: number
	entregaSentAt: number | null
	updatedAt: number
	headline: string
	prUrl: string | null
	files: number
}

export interface ExamStudentState {
	role: 'student'
	detectedTrack: ExamTrack | null
	groupName: string | null
	exam: ExamRecord | null
}

export interface ExamTeacherStudent {
	id: string
	name: string
	username: string
	groupId: string | null
	detectedTrack: ExamTrack | null
	exam: ExamSummary | null
}

export interface ExamTeacherState {
	role: 'teacher'
	groups: StudentGroup[]
	students: ExamTeacherStudent[]
}

export type ExamState = ExamStudentState | ExamTeacherState

export interface ExamProblem { field: string; index?: number; message: string }

export const TRACK_LABELS: Record<ExamTrack, { full: string; short: string }> = {
	rp: { full: '1.º · Resolución de problemas', short: 'RP' },
	pa: { full: '5.º y 7.º · PA y TE', short: 'PA y TE' },
}

export const emptyRpFicha = (): RpFicha => ({
	observations: Array.from({ length: OBSERVATIONS_COUNT }, () => ''),
	moment: '',
	ideas: ['', '', ''],
	choiceReason: '',
	signals: ['', ''],
	outOfScope: '',
	before: [],
})

export const emptyPaFicha = (): PaFicha => ({
	ticket: '',
	ideas: ['', '', ''],
	choiceReason: '',
	signals: ['', ''],
	outOfScope: '',
	before: [],
})

export const emptyRound = (): ExamRound => ({ asked: '', saw: '', adjusted: '' })

export const emptyRpEntrega = (): RpEntrega => ({
	firstPrompt: [],
	rounds: Array.from({ length: ROUNDS_START }, emptyRound),
	after: [],
})

export const emptyPaEntrega = (): PaEntrega => ({
	firstPrompt: [],
	careLine: '',
	after: [],
	prUrl: '',
})

/** Detects the exam track from a student group's name, or returns `null` so the student picks before sealing Step 1. */
export function detectExamTrack(groupName: string | null | undefined): ExamTrack | null {
	if (!groupName) return null
	const clean = groupName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
	const tokens = new Set(clean.split(/[^a-z0-9]+/).filter(Boolean))
	const isRp = clean.includes('resolucion') || clean.includes('problemas') || clean.includes('primero') || tokens.has('rp')
	const isPa = clean.includes('pipelines') || clean.includes('tecnologia') || clean.includes('quinto') || clean.includes('septimo') || tokens.has('pa') || tokens.has('te')
	if (isRp && !isPa) return 'rp'
	if (isPa && !isRp) return 'pa'
	return null
}

const GITHUB_PR_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)(?:\/(?:files|commits|checks)?)?(?:[?#].*)?$/i

export function parseGithubPrUrl(raw: string): { url: string; number: string } | null {
	const trimmed = raw.trim()
	const match = GITHUB_PR_RE.exec(trimmed)
	if (!match) return null
	return { url: trimmed, number: match[3] }
}

export const slotLimit = (slot: ExamFileSlot) => slot === 'before' ? BEFORE_MAX : slot === 'firstPrompt' ? PROMPT_MAX : AFTER_MAX

/** Why a file cannot be uploaded to a given slot, or `null`. The server repeats the type/size checks and verifies file bytes. */
export function examFileProblem(file: { type: string; size: number }, slot: ExamFileSlot, current: ExamFile[]): string | null {
	const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))
	const max = slotLimit(slot)
	if (EXAM_IMAGE_TYPES.includes(file.type)) {
		if (file.size > EXAM_IMAGE_BYTES) return `Esa captura pesa ${megabytes(file.size)} MB. El límite es ${megabytes(EXAM_IMAGE_BYTES)} MB.`
		return current.length >= max ? `Aquí caben hasta ${max} archivos. Quita uno para subir otro.` : null
	}
	if (EXAM_VIDEO_TYPES.includes(file.type)) {
		if (slot === 'firstPrompt') return 'Para tu primer mensaje sube solo capturas de imagen (PNG, JPG, WebP o GIF).'
		if (file.size > EXAM_VIDEO_BYTES) return `Ese video pesa ${megabytes(file.size)} MB. El límite es ${megabytes(EXAM_VIDEO_BYTES)} MB: graba menos tiempo o sube una captura.`
		return current.length >= max ? `Aquí caben hasta ${max} archivos. Quita uno para subir otro.` : null
	}
	return slot === 'firstPrompt'
		? 'Ese archivo no sirve aquí. Sube una captura PNG, JPG, WebP o GIF.'
		: 'Ese archivo no sirve aquí. Sube una captura PNG o JPG, o un clip MP4, WebM o MOV.'
}

const short = (text: string, least: number) => text.trim().length < least

/** What is missing before Step 1 can be sealed, in form order. Client and server run the same check. */
export function fichaProblems(track: 'rp', draft: RpFicha): ExamProblem[]
export function fichaProblems(track: 'pa', draft: PaFicha): ExamProblem[]
export function fichaProblems(track: ExamTrack, draft: ExamFicha): ExamProblem[]
export function fichaProblems(track: ExamTrack, draft: ExamFicha): ExamProblem[] {
	const problems: ExamProblem[] = []
	if (track === 'rp') {
		const rp = draft as RpFicha
		const filled = rp.observations.filter((item) => item.trim().length > 0)
		if (filled.length < OBSERVATIONS_MIN) {
			const firstEmpty = rp.observations.findIndex((item) => !item.trim())
			problems.push({ field: 'observations', index: firstEmpty === -1 ? 0 : firstEmpty, message: `Anota al menos ${OBSERVATIONS_MIN} cosas que notas jugando.` })
		}
		if (short(rp.moment, 3)) problems.push({ field: 'moment', message: 'Escribe el momento que vas a mejorar.' })
		const missingIdea = rp.ideas.findIndex((item) => !item.trim())
		if (missingIdea !== -1) problems.push({ field: 'ideas', index: missingIdea, message: `Escribe las 3 ideas distintas (falta la Idea ${['A', 'B', 'C'][missingIdea]}).` })
		if (short(rp.choiceReason, 8)) problems.push({ field: 'choiceReason', message: rp.choiceReason.trim() ? 'Explica un poco más por qué eliges esa idea.' : 'Di cuál idea eliges y por qué.' })
		const missingSignal = rp.signals.findIndex((item) => !item.trim())
		if (missingSignal !== -1) problems.push({ field: 'signals', index: missingSignal, message: `Escribe las 2 señales concretas (falta la Señal ${missingSignal + 1}).` })
		if (!rp.outOfScope.trim()) problems.push({ field: 'outOfScope', message: 'Escribe qué NO vas a tocar.' })
		if (rp.before.length < 1 || rp.before.length > BEFORE_MAX) problems.push({ field: 'before', message: 'Sube al menos una captura o clip de tu Antes.' })
		return problems
	}
	const pa = draft as PaFicha
	if (!pa.ticket.trim()) problems.push({ field: 'ticket', message: 'Escribe tu ticket de Linear.' })
	const missingOption = pa.ideas.findIndex((item) => !item.trim())
	if (missingOption !== -1) problems.push({ field: 'ideas', index: missingOption, message: `Escribe las 3 opciones distintas (falta la Opción ${['A', 'B', 'C'][missingOption]}).` })
	if (short(pa.choiceReason, 8)) problems.push({ field: 'choiceReason', message: pa.choiceReason.trim() ? 'Explica un poco más por qué eliges esa opción.' : 'Di cuál opción eliges y por qué.' })
	const missingSignal = pa.signals.findIndex((item) => !item.trim())
	if (missingSignal !== -1) problems.push({ field: 'signals', index: missingSignal, message: `Escribe las 2 señales concretas (falta la Señal ${missingSignal + 1}).` })
	if (!pa.outOfScope.trim()) problems.push({ field: 'outOfScope', message: 'Escribe qué queda fuera de alcance.' })
	if (pa.before.length < 1 || pa.before.length > BEFORE_MAX) problems.push({ field: 'before', message: 'Sube al menos una captura o clip de tu Antes.' })
	return problems
}

/** What is missing before Step 2 can be saved, in form order. Client and server run the same check. */
export function entregaProblems(track: 'rp', draft: RpEntrega): ExamProblem[]
export function entregaProblems(track: 'pa', draft: PaEntrega): ExamProblem[]
export function entregaProblems(track: ExamTrack, draft: ExamEntrega): ExamProblem[]
export function entregaProblems(track: ExamTrack, draft: ExamEntrega): ExamProblem[] {
	const problems: ExamProblem[] = []
	if (draft.firstPrompt.length < 1 || draft.firstPrompt.length > PROMPT_MAX) {
		problems.push({ field: 'firstPrompt', message: 'Sube la captura de tu primer mensaje.' })
	} else if (draft.firstPrompt.some((file) => file.kind !== 'image')) {
		problems.push({ field: 'firstPrompt', message: 'Tu primer mensaje solo acepta capturas de imagen.' })
	}

	if (track === 'rp') {
		const rp = draft as RpEntrega
		const complete = rp.rounds.filter((round) => round.asked.trim() && round.saw.trim() && round.adjusted.trim())
		const partialIndex = rp.rounds.findIndex((round) => {
			const filled = [round.asked, round.saw, round.adjusted].filter((value) => value.trim()).length
			return filled > 0 && filled < 3
		})
		if (partialIndex !== -1) {
			problems.push({ field: 'rounds', index: partialIndex, message: `La ronda ${partialIndex + 1} está a medias. Completa sus tres campos o déjala vacía.` })
		} else if (complete.length < 1) {
			problems.push({ field: 'rounds', index: 0, message: 'Completa al menos una ronda en tu bitácora (Pedí, Jugué y vi, y Ajusté o quité).' })
		}
		if (rp.after.length < 1 || rp.after.length > AFTER_MAX) problems.push({ field: 'after', message: 'Sube al menos una captura o clip de tu Después.' })
		return problems
	}

	const pa = draft as PaEntrega
	if (short(pa.careLine, 8)) problems.push({ field: 'careLine', message: pa.careLine.trim() ? 'Desarrolla un poco más tu línea de Cuidado.' : 'Escribe tu línea de Cuidado.' })
	if (pa.after.length < 1 || pa.after.length > AFTER_MAX) problems.push({ field: 'after', message: 'Sube al menos una captura o clip de tu Después.' })
	if (!pa.prUrl.trim()) problems.push({ field: 'prUrl', message: 'Pega el enlace a tu PR abierto en GitHub.' })
	else if (!parseGithubPrUrl(pa.prUrl)) problems.push({ field: 'prUrl', message: 'Usa un enlace válido de Pull Request en GitHub (https://github.com/…/pull/123).' })
	return problems
}

/** Plain-text summary copied from the sealed Step 1 card to start the student's first message to their agent / Codex. */
export function agentSummaryText(track: ExamTrack, ficha: ExamFicha): string {
	const signals = ficha.signals.map((item) => item.trim()).filter(Boolean)
	if (track === 'rp') {
		const rp = ficha as RpFicha
		return [
			rp.moment.trim() && `Momento a mejorar:\n${rp.moment.trim()}`,
			rp.choiceReason.trim() && `Decisión:\n${rp.choiceReason.trim()}`,
			signals.length > 0 && `En qué se va a notar:\n${signals.map((item) => `- ${item}`).join('\n')}`,
			rp.outOfScope.trim() && `Qué NO tocar:\n${rp.outOfScope.trim()}`,
		].filter(Boolean).join('\n\n')
	}
	const pa = ficha as PaFicha
	return [
		pa.ticket.trim() && `Ticket: ${pa.ticket.trim()}`,
		pa.choiceReason.trim() && `Decisión:\n${pa.choiceReason.trim()}`,
		signals.length > 0 && `Señales de que quedó bien hecho:\n${signals.map((item) => `- ${item}`).join('\n')}`,
		pa.outOfScope.trim() && `Fuera de alcance (NO tocar):\n${pa.outOfScope.trim()}`,
	].filter(Boolean).join('\n\n')
}

/** Prompt for the PR reviewer in PA/TE Step 2. Substitutes the PR number once the student pastes their PR URL. */
export function reviewerPromptText(prUrl: string, ticket?: string): string {
	const pr = parseGithubPrUrl(prUrl)
	const number = pr ? pr.number : '[número]'
	const line = `Revisa el PR #${number} contra este ticket. Dime qué pide el ticket que el PR no cumple y qué cambió que el ticket no pedía.`
	const cleanTicket = ticket?.trim()
	return cleanTicket ? `${line}\n\nTicket: ${cleanTicket}` : line
}

/** PR description summary for PA/TE Step 2: decision + signals + Cuidado line ready to paste on GitHub. */
export function prSummaryText(ficha: PaFicha, careLine: string): string {
	const signals = ficha.signals.map((item) => item.trim()).filter(Boolean)
	return [
		ficha.ticket.trim() && `Ticket: ${ficha.ticket.trim()}`,
		ficha.choiceReason.trim() && `## Decisión\n${ficha.choiceReason.trim()}`,
		signals.length > 0 && `## En qué se nota\n${signals.map((item) => `- ${item}`).join('\n')}`,
		careLine.trim() && `## Cuidado\n${careLine.trim()}`,
	].filter(Boolean).join('\n\n')
}

export function examFileIds(stored: ExamStored): string[] {
	return [...new Set([
		...stored.ficha.before.map((file) => file.id),
		...(stored.entrega?.firstPrompt.map((file) => file.id) ?? []),
		...(stored.entrega?.after.map((file) => file.id) ?? []),
	])]
}
