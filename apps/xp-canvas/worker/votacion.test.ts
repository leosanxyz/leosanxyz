import { createRequire } from 'node:module'
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
import { describe, expect, it } from 'vitest'
import type { TLRecord } from '@tldraw/tlschema'
import { handleVotacion, myVotes } from './votacion'
import { canvasSchema } from './boardSnapshot'
import type { PortalUser } from '../shared/portal'
import type { VotacionShape } from '../shared/votacionShape'

const student = (id: string) => ({ id, name: id, role: 'student' }) as PortalUser
const teacher = { id: 'teacher', name: 'Leo', role: 'teacher' } as PortalUser

/** El SQL real de SQLite con la forma de `ctx.storage.sql` y un documento de una sola figura. */
function fixture(props: Partial<VotacionShape['props']> = {}) {
	const db = new DatabaseSync(':memory:')
	const sql = { exec: (query: string, ...params: (string | number)[]) => {
		const statement = db.prepare(query)
		const rows: unknown[] = /^\s*SELECT/i.test(query) ? statement.all(...params) : (statement.run(...params), [])
		return { toArray: () => rows }
	} } as unknown as SqlStorage
	const shape = canvasSchema.types.shape.create({ id: 'shape:voto' as never, type: 'votacion', parentId: 'page:clase' as never, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {},
		props: { w: 640, h: 400, title: '', label: 'PR #4', status: 'open', round: 'r1', votes: 0, pass: 0, back: 0, ...props } }) as VotacionShape
	const records = new Map<string, TLRecord>([[shape.id, shape]])
	const store = { get: (id: string) => records.get(id), set: (id: string, record: TLRecord) => { canvasSchema.types.shape.validate(record); records.set(id, record) } }
	const run = (user: PortalUser, command: Parameters<typeof handleVotacion>[3]) => handleVotacion(sql, (fn) => fn(store), user, command)
	const current = () => (records.get(shape.id) as VotacionShape).props
	return { sql, run, current, records }
}

describe('votación en el servidor', () => {
	it('guarda un voto por alumno, deja cambiarlo y solo publica cuántos votaron', () => {
		const f = fixture()
		expect(f.run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' })).toEqual({ status: 200, body: { type: 'vote', vote: { shapeId: 'shape:voto', round: 'r1', choice: 'pass' } } })
		f.run(student('beto'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' })
		f.run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'back' })
		expect(f.current()).toMatchObject({ status: 'open', votes: 2, pass: 0, back: 0 })
		expect(myVotes(f.sql, 'ana')).toEqual([{ shapeId: 'shape:voto', round: 'r1', choice: 'back' }])
	})

	it('revela el conteo por opción solo al maestro que lo pide', () => {
		const f = fixture()
		f.run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' })
		f.run(student('beto'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'back' })
		f.run(student('caro'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' })
		expect(f.run(student('ana'), { action: 'vote-reveal', shapeId: 'shape:voto' }).status).toBe(403)
		expect(f.current().status).toBe('open')
		expect(f.run(teacher, { action: 'vote-reveal', shapeId: 'shape:voto' }).status).toBe(200)
		expect(f.current()).toMatchObject({ status: 'revealed', votes: 3, pass: 2, back: 1 })
		expect(f.run(student('dani'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'back' })).toMatchObject({ status: 409 })
		expect(f.current()).toMatchObject({ votes: 3, pass: 2, back: 1 })
	})

	it('rechaza votos del maestro, de otra ronda o con la votación cerrada', () => {
		expect(fixture().run(teacher, { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' }).status).toBe(403)
		expect(fixture().run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r0', choice: 'pass' }).status).toBe(409)
		expect(fixture({ status: 'idle' }).run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' }).status).toBe(409)
		expect(fixture({ status: 'idle' }).run(teacher, { action: 'vote-reveal', shapeId: 'shape:voto' }).status).toBe(409)
		expect(fixture().run(student('ana'), { action: 'vote', shapeId: 'shape:otra', round: 'r1', choice: 'pass' }).status).toBe(409)
	})

	it('una nueva ronda no hereda los votos de la anterior', () => {
		const f = fixture()
		f.run(student('ana'), { action: 'vote', shapeId: 'shape:voto', round: 'r1', choice: 'pass' })
		f.records.set('shape:voto', { ...f.records.get('shape:voto') as VotacionShape, props: { ...f.current(), status: 'open', round: 'r2', votes: 0 } })
		f.run(student('beto'), { action: 'vote', shapeId: 'shape:voto', round: 'r2', choice: 'back' })
		expect(f.current()).toMatchObject({ votes: 1 })
		expect(myVotes(f.sql, 'ana')).toEqual([])
		f.run(teacher, { action: 'vote-reveal', shapeId: 'shape:voto' })
		expect(f.current()).toMatchObject({ votes: 1, pass: 0, back: 1 })
	})
})
