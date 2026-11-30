import { describe, expect, it } from 'vitest'
import { PageRecordType, type TLPage, type TLRecord } from '@tldraw/tlschema'
import { canvasSchema, emptyMailboxes, validateBoardSnapshot } from './boardSnapshot'
import { parseQuestionCommand } from '../shared/questionShape'

const page = PageRecordType.create({ id: PageRecordType.createId('transfer-test'), name: 'Clase', index: 'a1' as TLPage['index'] })
const snapshot = { schema: canvasSchema.serialize(), documents: [{ state: page, lastChangedClock: 90 }], clock: 90 }

describe('canvas imports', () => {
	it('preserves document records while starting an independent sync history', () => {
		const copy = validateBoardSnapshot(snapshot)
		expect(copy.documents).toEqual([{ state: page, lastChangedClock: 0 }])
		expect(copy.clock).toBe(0)
		expect(copy.tombstones).toEqual({})
	})
	it('rejects malformed records, duplicate ids, missing pages and session data', () => {
		for (const value of [null, {}, { ...snapshot, documents: [] }, { ...snapshot, documents: [...snapshot.documents, ...snapshot.documents] }, { ...snapshot, documents: [{ state: { ...page, name: 4 } }] }, { ...snapshot, documents: [{ state: { id: 'camera:private', typeName: 'camera', x: 0, y: 0, z: 1, meta: {} } }] }]) expect(() => validateBoardSnapshot(value)).toThrow()
	})
	it('accepts the Esquiva demo and rejects versions that do not exist', () => {
		const demo = canvasSchema.types.shape.create({ id: 'shape:esquiva' as never, type: 'esquiva', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props: { w: 1060, h: 600, paso: 0, antes: false } })
		const copia = (paso: number) => validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: { ...demo, props: { w: 1060, h: 600, paso, antes: false } }, lastChangedClock: 1 }] })
		expect(copia(5).documents).toHaveLength(2)
		for (const paso of [-1, 6, 2.5]) expect(() => copia(paso)).toThrow()
	})
	it('copies a capsule unsealed and without bets', () => {
		const props = { w: 440, h: 720, question: '¿Qué arregla el bug?', outcomes: ['Nada', 'Un estado', 'Quitar la puerta'], opensAt: 1_700_000_000_000, status: 'resolved' as const, revision: 'r1', counts: [9, 4, 1], stakes: [300, 110, 30], read: 2,
			drawnId: 'b1', drawnName: 'Pau', drawnOutcome: 0, drawnStake: 50, drawnReason: 'Que se regrese.', drawnBonus: 75, winner: 1, payouts: [{ name: 'Dana', stake: 80, paid: 465 }] }
		const capsule = canvasSchema.types.shape.create({ id: 'shape:capsula' as never, type: 'capsule', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props })
		const copy = emptyMailboxes(validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: capsule, lastChangedClock: 1 }] }))
		const copied = copy.documents.find((record) => record.state.id === capsule.id)?.state as TLRecord | undefined
		expect(copied?.typeName === 'shape' && copied.type === 'capsule' && copied.props).toMatchObject({ question: props.question, outcomes: props.outcomes, status: 'draft', counts: [0, 0, 0], stakes: [0, 0, 0], read: 0, drawnId: '', winner: -1, payouts: [] })
		expect(copied?.typeName === 'shape' && copied.type === 'capsule' && copied.props.revision).not.toBe('r1')
		for (const wrong of [{ outcomes: ['Una'] }, { stakes: [1, 2, 300_000] }, { status: 'open' }, { drawnOutcome: 4 }]) {
			expect(() => validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: { ...capsule, props: { ...props, ...wrong } }, lastChangedClock: 1 }] })).toThrow()
		}
		expect(parseQuestionCommand({ action: 'capsule-draw', shapeId: 'shape:capsula' })).toEqual({ action: 'capsule-draw', shapeId: 'shape:capsula' })
	})
	it('copies a running timer back to ready and rejects impossible durations', () => {
		const props = { w: 640, h: 400, duration: 20 * 60_000, endsAt: 1_800_000_000_000, pausedLeft: 0 }
		const timer = canvasSchema.types.shape.create({ id: 'shape:tiempo' as never, type: 'temporizador', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props })
		const copy = emptyMailboxes(validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: timer, lastChangedClock: 1 }, { state: { ...timer, id: 'shape:pausa', props: { ...props, endsAt: 0, pausedLeft: 90_000 } }, lastChangedClock: 1 }] }))
		for (const id of ['shape:tiempo', 'shape:pausa']) {
			const copied = copy.documents.find((record) => record.state.id === id)?.state as TLRecord | undefined
			expect(copied?.typeName === 'shape' && copied.type === 'temporizador' && copied.props).toEqual({ ...props, endsAt: 0 })
		}
		for (const wrong of [{ duration: 0 }, { duration: 1000 * 60_000 }, { endsAt: -1 }, { pausedLeft: -1 }, { extra: true }]) {
			expect(() => validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: { ...timer, props: { ...props, ...wrong } }, lastChangedClock: 1 }] })).toThrow()
		}
	})

	it('copies a vote back to ready, without counts and in a new round', () => {
		const props = { w: 640, h: 400, title: '¿Pasa a main?', label: 'PR #4 · Miguel', status: 'revealed' as const, round: 'r1', votes: 5, pass: 3, back: 2 }
		const vote = canvasSchema.types.shape.create({ id: 'shape:voto' as never, type: 'votacion', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props })
		const copy = emptyMailboxes(validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: vote, lastChangedClock: 1 }] }))
		const copied = copy.documents.find((record) => record.state.id === vote.id)?.state as TLRecord | undefined
		expect(copied?.typeName === 'shape' && copied.type === 'votacion' && copied.props).toMatchObject({ title: props.title, label: props.label, status: 'idle', votes: 0, pass: 0, back: 0 })
		expect(copied?.typeName === 'shape' && copied.type === 'votacion' && copied.props.round).not.toBe('r1')
		for (const wrong of [{ status: 'closed' }, { votes: -1 }, { round: '' }, { title: 'x'.repeat(61) }]) {
			expect(() => validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: { ...vote, props: { ...props, ...wrong } }, lastChangedClock: 1 }] })).toThrow()
		}
	})

	it('copies a mailbox closed and empty, and rejects impossible counts', () => {
		const props = { w: 440, h: 560, prompt: '¿Qué notaste?', open: true, round: 3, count: 12, drawn: 4, letter: 'La sombra del pez', letterId: 'carta-1' }
		const mailbox = canvasSchema.types.shape.create({ id: 'shape:buzon' as never, type: 'mailbox', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props })
		const copy = emptyMailboxes(validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: mailbox, lastChangedClock: 1 }] }))
		const copied = copy.documents.find((record) => record.state.id === mailbox.id)?.state as TLRecord | undefined
		expect(copied?.typeName === 'shape' && copied.type === 'mailbox' && copied.props).toMatchObject({ prompt: '¿Qué notaste?', open: false, round: 1, count: 0, drawn: 0, letter: '', letterId: '' })
		for (const wrong of [{ count: -1 }, { round: 0 }, { prompt: '  ' }, { letter: 'x'.repeat(561) }]) {
			expect(() => validateBoardSnapshot({ ...snapshot, documents: [...snapshot.documents, { state: { ...mailbox, props: { ...props, ...wrong } }, lastChangedClock: 1 }] })).toThrow()
		}
	})
	it('accepts letters of up to 280 characters, counting an emoji as one', () => {
		const letter = (text: unknown) => parseQuestionCommand({ action: 'letter', shapeId: 'shape:buzon', round: 1, text })
		expect(letter('  Hola\r\n\n\n\nmundo  ')).toEqual({ action: 'letter', shapeId: 'shape:buzon', round: 1, text: 'Hola\n\nmundo', anonymous: false })
		expect(letter('🐟'.repeat(280))).toMatchObject({ text: '🐟'.repeat(280) })
		expect(parseQuestionCommand({ action: 'letter', shapeId: 'shape:buzon', round: 1, text: 'sin firma', anonymous: true })).toMatchObject({ anonymous: true })
		for (const text of ['', '   ', 'x'.repeat(281), 42]) expect(() => letter(text)).toThrow()
		expect(() => parseQuestionCommand({ action: 'letter', shapeId: 'buzon', round: 1, text: 'hola' })).toThrow()
		expect(parseQuestionCommand({ action: 'mailbox-draw', shapeId: 'shape:buzon' })).toEqual({ action: 'mailbox-draw', shapeId: 'shape:buzon' })
	})
})

it('migrates existing questions to 100 points and no recorded winner without changing their answers', async () => {
	const { createTLSchema, defaultShapeSchemas } = await import('@tldraw/tlschema')
	const { questionShapeProps } = await import('../shared/questionShape')
	const { points: _points, correctBy: _correctBy, ...oldProps } = questionShapeProps
	const previous = createTLSchema({ shapes: { ...defaultShapeSchemas, question: { props: oldProps } } })
	const oldQuestion = previous.types.shape.create({ id: 'shape:old-question' as never, type: 'question', parentId: page.id, index: 'a1' as never, x: 0, y: 0, rotation: 0, isLocked: false, opacity: 1, meta: {}, props: { w: 480, h: 400, question: 'Anterior', answers: ['A', 'B', 'C', 'D'], correct: 0, answered: [1], revision: 'original' } as never })
	const migrated = validateBoardSnapshot({ ...snapshot, schema: previous.serialize(), documents: [...snapshot.documents, { state: oldQuestion, lastChangedClock: 0 }] })
	const question = migrated.documents.find((record) => record.state.id === oldQuestion.id)?.state as TLRecord | undefined
	expect(question?.typeName === 'shape' && question.type === 'question' && question.props).toMatchObject({ points: 100, correctBy: '', answered: [1], revision: 'original' })
	for (const points of [-1, .5, 1000001, Infinity, NaN]) expect(() => questionShapeProps.points.validate(points)).toThrow()
})
