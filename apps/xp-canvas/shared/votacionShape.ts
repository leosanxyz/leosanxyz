import { T } from '@tldraw/validate'
import type { TLShape } from '@tldraw/tlschema'

export const VOTE_TITLE = '¿Pasa a main?'
export const VOTE_TITLE_MAX = 60
export const VOTE_LABEL_MAX = 40
export const VOTES_MAX = 999

const limited = (min: number, max: number, message: string) => T.string.refine((value) => {
	if (value.length < min || value.length > max) throw new Error(message)
	return value
})
const count = T.integer.refine((value) => {
	if (value < 0 || value > VOTES_MAX) throw new Error('Conteo inválido.')
	return value
})

/**
 * Votación: el grupo decide si un PR pasa a main. Los votos viven en el servidor; aquí solo lo público:
 * cuántos votaron mientras está abierta y, al revelar, cuántos por opción.
 */
export const votacionShapeProps = {
	w: T.positiveNumber, h: T.positiveNumber,
	/** Vacío muestra «¿Pasa a main?». */
	title: limited(0, VOTE_TITLE_MAX, 'Título demasiado largo.'),
	/** La ronda o el PR, como «PR #4 · Miguel». Opcional. */
	label: limited(0, VOTE_LABEL_MAX, 'Etiqueta demasiado larga.'),
	status: T.literalEnum('idle', 'open', 'revealed'),
	/** Cambia en cada ronda. Los votos van atados a una ronda, así que una nueva empieza en cero. */
	round: limited(1, 100, 'Ronda inválida.'),
	votes: count,
	/** Solo se llenan al revelar. */
	pass: count,
	back: count,
}

export type VoteStatus = 'idle' | 'open' | 'revealed'
export type VoteChoice = 'pass' | 'back'
export type Verdict = VoteChoice | 'tie'
type Props = { w: number; h: number; title: string; label: string; status: VoteStatus; round: string; votes: number; pass: number; back: number }
declare module '@tldraw/tlschema' {
	export interface TLGlobalShapePropsMap {
		votacion: Props
	}
}
export type VotacionShape = TLShape<'votacion'>

/** El voto de un alumno, tal como lo ve él. */
export type MyVote = { shapeId: string; round: string; choice: VoteChoice }
export type VotacionCommand =
	| { action: 'vote'; shapeId: string; round: string; choice: VoteChoice }
	| { action: 'vote-reveal'; shapeId: string }
export type VotacionReply = { type: 'vote'; vote: MyVote } | { type: 'vote-revealed' }

export function parseVotacionCommand(data: Record<string, unknown>): VotacionCommand | null {
	const shapeId = typeof data.shapeId === 'string' && data.shapeId.startsWith('shape:') && data.shapeId.length <= 100 ? data.shapeId : null
	if (!shapeId) return null
	if (data.action === 'vote-reveal') return { action: 'vote-reveal', shapeId }
	if (data.action !== 'vote' || typeof data.round !== 'string' || !data.round || data.round.length > 100) return null
	return data.choice === 'pass' || data.choice === 'back' ? { action: 'vote', shapeId, round: data.round, choice: data.choice } : null
}

/** Gana la opción con estrictamente más votos. Cero votos es empate. */
export const verdict = ({ pass, back }: { pass: number; back: number }): Verdict => pass > back ? 'pass' : back > pass ? 'back' : 'tie'

/** Cuenta los votos de la ronda. `votes` viene de la tabla del servidor, un voto por alumno. */
export function tally(votes: { choice: string }[]) {
	const pass = votes.filter((vote) => vote.choice === 'pass').length, back = votes.filter((vote) => vote.choice === 'back').length
	return { votes: Math.min(VOTES_MAX, pass + back), pass: Math.min(VOTES_MAX, pass), back: Math.min(VOTES_MAX, back) }
}

/** Abrir: la ronda actual empieza a recibir votos y no muestra conteos por opción. */
export const openVote = (): Partial<Props> => ({ status: 'open', pass: 0, back: 0 })

/** Nueva ronda: otra ronda, sin votos y sin el PR anterior, lista para abrir. */
export const newRound = (round: string): Partial<Props> => ({ status: 'idle', round, label: '', votes: 0, pass: 0, back: 0 })

/** Por qué el servidor rechaza un voto, o `null` si lo acepta. */
export function voteProblem(props: Pick<Props, 'status' | 'round'>, round: string) {
	if (props.status === 'idle') return 'La votación todavía no abre.'
	if (props.status === 'revealed') return 'La votación ya cerró.'
	if (props.round !== round) return 'Empezó otra ronda. Vuelve a votar.'
	return null
}

export const votesText = (votes: number) => votes === 1 ? '1 voto' : `${votes} votos`
