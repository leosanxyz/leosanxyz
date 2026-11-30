import type { TLRecord } from '@tldraw/tlschema'
import type { PortalUser } from '../shared/portal'
import { tally, voteProblem, type MyVote, type VotacionCommand, type VotacionReply, type VotacionShape, type VoteChoice } from '../shared/votacionShape'

type Store = { get(id: string): TLRecord | undefined; set(id: string, record: TLRecord): void }
type Result = { status: number; body: VotacionReply | { error: string } }

function tables(sql: SqlStorage) {
	sql.exec('CREATE TABLE IF NOT EXISTS votacion_votes (shape_id TEXT NOT NULL, round TEXT NOT NULL, user_id TEXT NOT NULL, choice TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (shape_id, round, user_id))')
}

function votacion(store: Store, shapeId: string) {
	const shape = store.get(shapeId)
	return shape && shape.typeName === 'shape' && shape.type === 'votacion' ? shape as VotacionShape : null
}

const roundVotes = (sql: SqlStorage, shape: VotacionShape) => sql.exec<{ choice: string }>('SELECT choice FROM votacion_votes WHERE shape_id = ? AND round = ?', shape.id, shape.props.round).toArray()

/** Los votos de un alumno en este canvas, para que vea el suyo al volver a conectarse. */
export function myVotes(sql: SqlStorage, userId: string): MyVote[] {
	tables(sql)
	return sql.exec<{ shape_id: string; round: string; choice: VoteChoice }>('SELECT shape_id, round, choice FROM votacion_votes WHERE user_id = ?', userId).toArray()
		.map((row) => ({ shapeId: row.shape_id, round: row.round, choice: row.choice }))
}

// Los votos viven aquí y no en el documento: nadie ve por qué opción va el grupo antes de revelar.
// Un voto por alumno y ronda; volver a votar lo reemplaza. El conteo se recalcula siempre desde la tabla.
export function handleVotacion(sql: SqlStorage, transaction: <T>(fn: (store: Store) => T) => T, user: PortalUser, command: VotacionCommand): Result {
	if (command.action === 'vote' && user.role !== 'student') return { status: 403, body: { error: 'Solo los alumnos votan.' } }
	if (command.action === 'vote-reveal' && user.role !== 'teacher') return { status: 403, body: { error: 'Solo el maestro revela la votación.' } }
	tables(sql)
	let reply: VotacionReply | null = null
	const problem = transaction((store) => {
		const shape = votacion(store, command.shapeId)
		if (!shape) return 'Esta votación ya no existe.'
		if (command.action === 'vote') {
			const problem = voteProblem(shape.props, command.round)
			if (problem) return problem
			sql.exec('INSERT OR REPLACE INTO votacion_votes (shape_id, round, user_id, choice, updated_at) VALUES (?, ?, ?, ?, ?)', shape.id, shape.props.round, user.id, command.choice, Date.now())
			// Las rondas anteriores ya no cuentan para nadie.
			sql.exec('DELETE FROM votacion_votes WHERE shape_id = ? AND round != ?', shape.id, shape.props.round)
			const { votes } = tally(roundVotes(sql, shape))
			if (votes !== shape.props.votes) store.set(shape.id, { ...shape, props: { ...shape.props, votes } })
			reply = { type: 'vote', vote: { shapeId: shape.id, round: shape.props.round, choice: command.choice } }
			return null
		}
		if (shape.props.status !== 'open') return 'La votación no está abierta.'
		store.set(shape.id, { ...shape, props: { ...shape.props, status: 'revealed', ...tally(roundVotes(sql, shape)) } })
		reply = { type: 'vote-revealed' }
		return null
	})
	if (problem || !reply) return { status: 409, body: { error: problem ?? 'No pude guardar el voto.' } }
	return { status: 200, body: reply }
}
