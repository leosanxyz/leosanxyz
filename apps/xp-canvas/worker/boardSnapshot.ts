import { createTLSchema, defaultShapeSchemas, type TLRecord } from '@tldraw/tlschema'
import type { RoomSnapshot } from '@tldraw/sync-core'
import { questionShapeProps, questionShapeMigrations } from '../shared/questionShape'
import { gachaponShapeProps, gachaponShapeMigrations } from '../shared/gachaponShape'
import { resourceShapeProps } from '../shared/resourceShape'
import { esquivaShapeProps } from '../shared/esquivaShape'
import { mailboxShapeProps } from '../shared/mailboxShape'
import { parejasShapeProps } from '../shared/parejasShape'
import { capsuleShapeProps } from '../shared/capsuleShape'
import { temporizadorShapeProps } from '../shared/temporizadorShape'
import { newRound, votacionShapeProps } from '../shared/votacionShape'

export const canvasSchema = createTLSchema({
	shapes: { ...defaultShapeSchemas, gachapon: { props: gachaponShapeProps, migrations: gachaponShapeMigrations }, resource: { props: resourceShapeProps }, question: { props: questionShapeProps, migrations: questionShapeMigrations }, esquiva: { props: esquivaShapeProps }, mailbox: { props: mailboxShapeProps }, parejas: { props: parejasShapeProps }, capsule: { props: capsuleShapeProps }, temporizador: { props: temporizadorShapeProps }, votacion: { props: votacionShapeProps } },
})

/** Imports contain document records, never another user's camera or session state. */
export function validateBoardSnapshot(value: unknown): RoomSnapshot {
	if (!value || typeof value !== 'object') throw new Error('Copia inválida.')
	const snapshot = value as RoomSnapshot
	if (!snapshot.schema || !Array.isArray(snapshot.documents) || snapshot.documents.length > 25_000) throw new Error('Copia inválida.')
	const store: Record<string, TLRecord> = Object.create(null)
	for (const document of snapshot.documents) {
		const record = document?.state as TLRecord
		if (!record || typeof record.id !== 'string' || store[record.id]) throw new Error('Registros inválidos o duplicados.')
		store[record.id] = record
	}
	const migrated = canvasSchema.migrateStoreSnapshot({ store, schema: snapshot.schema })
	if (migrated.type !== 'success') throw new Error('Esta copia utiliza una versión incompatible del canvas.')
	let pages = 0
	for (const record of Object.values(migrated.value)) {
		const type = canvasSchema.types[record.typeName]
		if (!type || type.scope !== 'document') throw new Error('La copia contiene datos que no son del documento.')
		type.validate(record)
		if (record.typeName === 'page') pages++
	}
	if (!pages) throw new Error('La copia no contiene ninguna página.')
	return {
		clock: 0, documentClock: 0, tombstones: {}, schema: canvasSchema.serialize(),
		documents: Object.values(migrated.value).map((state) => ({ state, lastChangedClock: 0 })),
	}
}

/** Una copia empieza con los buzones cerrados y vacíos, las cápsulas sin sellar y los temporizadores y las votaciones listos: las cartas, los votos y las apuestas se quedan en el canvas original. */
export function emptyMailboxes(snapshot: RoomSnapshot): RoomSnapshot {
	return { ...snapshot, documents: snapshot.documents.map((document) => {
		const record = document.state as TLRecord
		if (record.typeName !== 'shape') return document
		if (record.type === 'mailbox') return { ...document, state: { ...record, props: { ...record.props, open: false, round: 1, count: 0, drawn: 0, letter: '', letterId: '' } } }
		if (record.type === 'capsule') return { ...document, state: { ...record, props: { ...record.props, status: 'draft', revision: crypto.randomUUID(), counts: record.props.outcomes.map(() => 0), stakes: record.props.outcomes.map(() => 0), read: 0, drawnId: '', drawnName: '', drawnOutcome: -1, drawnStake: 0, drawnReason: '', drawnBonus: 0, winner: -1, payouts: [] } } }
		if (record.type === 'temporizador') return { ...document, state: { ...record, props: { ...record.props, endsAt: 0, pausedLeft: 0 } } }
		if (record.type === 'votacion') return { ...document, state: { ...record, props: { ...record.props, ...newRound(crypto.randomUUID()), label: record.props.label } } }
		return document
	}) }
}
