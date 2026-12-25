import { createUserId } from '@tldraw/tlschema'
import { atom, react, type Editor } from 'tldraw'
import { describe, expect, it } from 'vitest'
import { collectConnectedStudents, connectedStudents } from './studentPresence'

describe('student hand presence', () => {
	it('keeps one student and a raised hand when another tab has its hand down', () => {
		const raised = { userId: createUserId('ana'), userName: 'Ana', meta: { handRaised: true } }
		const lowered = { ...raised, meta: { handRaised: false } }
		for (const peers of [[raised, lowered], [lowered, raised]]) {
			expect(collectConnectedStudents(peers)).toEqual([{ userId: createUserId('ana'), userName: 'Ana', handRaised: true }])
		}
		expect(collectConnectedStudents([lowered])[0].handRaised).toBe(false)
		expect(collectConnectedStudents([])).toEqual([])
	})
	it('excludes the teacher and treats missing or non-boolean flags as lowered hands', () => {
		expect(collectConnectedStudents([
			{ userId: createUserId('luis'), userName: 'Luis', meta: {} },
			{ userId: createUserId('teacher'), userName: 'Leo', meta: { handRaised: true } },
			{ userId: createUserId('ana'), userName: 'Ana', meta: { handRaised: 'true' } },
		])).toEqual([
			{ userId: createUserId('ana'), userName: 'Ana', handRaised: false },
			{ userId: createUserId('luis'), userName: 'Luis', handRaised: false },
		])
	})
	it('changes only when someone enters, leaves or uses their hand, never with a cursor', () => {
		const peer = (name: string, handRaised = false, x = 0) => ({ userId: createUserId(name), userName: name, cursor: { x, y: 0 }, meta: { handRaised } })
		const peers = atom<ReturnType<typeof peer>[]>('peers', [peer('ana'), peer('luis')]), seen: string[] = []
		const editor = { store: { query: { records: () => peers } }, getInstanceState: () => ({ meta: {} }) } as unknown as Editor
		const students = connectedStudents(editor)
		const stop = react('list', () => { seen.push(students.get().map((student) => student.userName + (student.handRaised ? '!' : '')).join()) })
		for (let x = 1; x < 50; x++) peers.set([peer('ana', false, x), peer('luis')])
		peers.set([peer('ana', true), peer('luis')]); peers.set([peer('ana'), peer('luis')]); peers.set([peer('luis')]); peers.set([peer('luis'), peer('mar')])
		stop()
		expect(seen).toEqual(['ana,luis', 'ana!,luis', 'ana,luis', 'luis', 'luis,mar'])
	})
})
