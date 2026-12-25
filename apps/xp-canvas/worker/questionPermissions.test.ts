import { describe, expect, it, vi } from 'vitest'
import type { CanvasEnv } from './access'

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(readonly ctx: unknown, readonly env: unknown) {} } }))
vi.stubGlobal('WebSocketRequestResponsePair', class {})
vi.stubGlobal('WebSocket', { OPEN: 1 })
const { TldrawDurableObject } = await import('./TldrawDurableObject')

/** A canvas with a teacher and these students connected; `allowed` can answer, whether they are here or not. */
function canvas(students: string[], allowed: string[]) {
	const reads = { attachments: 0 }, sent: Record<string, string[]> = {}
	const sockets = ['teacher', ...students].map((id) => ({
		readyState: 1,
		deserializeAttachment: () => { reads.attachments++; return { sessionId: id, authExpiresAt: Infinity, portal: { user: { id, role: id === 'teacher' ? 'teacher' : 'student' } } } },
	}))
	const sql = { exec: (query: string) => ({ toArray: () => query.includes('FROM question_permissions') ? allowed.map((user_id) => ({ user_id })) : [] }) }
	const object = new TldrawDurableObject({ setWebSocketAutoResponse() {}, getWebSockets: () => sockets, storage: { sql } } as unknown as DurableObjectState, {} as CanvasEnv)
	const inside = object as unknown as { room: unknown; broadcastQuestionPermissions(): void }
	inside.room = { sendCustomMessage: (id: string, message: { allowedUserIds: string[] }) => { sent[id] = message.allowedUserIds } }
	return { tell: () => inside.broadcastQuestionPermissions(), reads, sent }
}

describe('telling a class who may answer', () => {
	it('shows the teacher everyone allowed, and a student only those who are here', () => {
		const { tell, sent } = canvas(['ana', 'luis', 'eva'], ['luis', 'gone', 'ana'])
		tell()
		expect(sent).toEqual({ teacher: ['luis', 'gone', 'ana'], ana: ['luis', 'ana'], luis: ['luis', 'ana'], eva: ['luis', 'ana'] })
	})
	it('reads each connection once, however many are allowed', () => {
		const students = Array.from({ length: 40 }, (_, i) => `student-${i}`), { tell, reads, sent } = canvas(students, students)
		tell()
		expect(Object.keys(sent)).toHaveLength(41)
		expect(reads.attachments).toBe(41)
	})
})
