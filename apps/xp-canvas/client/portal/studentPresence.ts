import { useMemo } from 'react'
import { computed, useValue, type Editor } from 'tldraw'
import type { PortalUser } from '../../shared/portal'
import { createUserId, getDefaultUserPresence, TLINSTANCE_ID, type TLInstancePresence, type TLStore, type TLUser } from '@tldraw/tlschema'

export function getCanvasUserPresence(store: TLStore, user: TLUser) {
	const presence = getDefaultUserPresence(store, user)
	if (!presence) return null
	return { ...presence, meta: { ...presence.meta, handRaised: store.get(TLINSTANCE_ID)?.meta.handRaised === true } }
}

// Use every session: the most recently active tab may not be the one with a raised hand.
export function collectConnectedStudents(peers: Pick<TLInstancePresence, 'userId' | 'userName' | 'meta'>[]) {
	const students = new Map<string, { userId: string; userName: string; handRaised: boolean }>()
	for (const peer of peers) {
		if (peer.userId === createUserId('teacher')) continue
		const previous = students.get(peer.userId)
		students.set(peer.userId, {
			userId: peer.userId,
			userName: peer.userName,
			handRaised: previous?.handRaised === true || peer.meta.handRaised === true,
		})
	}
	return [...students.values()].sort((a, b) => a.userName.localeCompare(b.userName, 'es'))
}

type ConnectedStudent = ReturnType<typeof collectConnectedStudents>[number]
const sameStudents = (a: ConnectedStudent[], b: ConnectedStudent[]) => a.length === b.length && a.every((student, i) =>
	student.userId === b[i].userId && student.userName === b[i].userName && student.handRaised === b[i].handRaised)

/** Presence changes with every cursor movement; this list, only when someone enters, leaves or uses their hand. */
export function connectedStudents(editor: Pick<Editor, 'store' | 'getInstanceState'> | null, user?: PortalUser | null) {
	return computed('connected students including self', () => {
		const peers = editor?.store.query.records('instance_presence').get() ?? []
		return collectConnectedStudents(user?.role === 'student' && editor ? [...peers, {
			userId: createUserId(user.id), userName: user.name, meta: editor.getInstanceState().meta,
		}] : peers)
	}, { isEqual: sameStudents })
}

export function useConnectedStudents(editor: Editor | null, user?: PortalUser | null) {
	return useValue(useMemo(() => connectedStudents(editor, user), [editor, user]))
}
