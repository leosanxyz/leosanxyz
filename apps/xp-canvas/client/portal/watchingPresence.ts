import type { TLStore, TLUser } from '@tldraw/tlschema'
import { atom } from 'tldraw'
import { getCanvasUserPresence } from './studentPresence'

const WATCHING_INTERVAL = 200
/** Cursor traffic grows with the square of the people connected; below this many others it is no burden. */
const CROWD = 10
export const isCrowded = (store: TLStore) => store.query.ids('instance_presence').get().size >= CROWD

/**
 * The presence of a student who is watching a class. Everyone receives every cursor, so a full class moving at tldraw's
 * 30 updates a second kept the canvas too busy to pass on the teacher's strokes. Five a second are enough for a cursor
 * that only watches; anything else, like a raised hand, still goes out at once. A small group keeps tldraw's rate.
 */
export function createWatchingPresence(interval = WATCHING_INTERVAL) {
	const beat = atom('watching presence beat', 0)
	let sent: ReturnType<typeof getCanvasUserPresence> = null, sentAt = -Infinity, timer: ReturnType<typeof setTimeout> | undefined
	return (store: TLStore, user: TLUser) => {
		beat.get()
		const next = getCanvasUserPresence(store, user), wait = sentAt + interval - Date.now()
		if (!sent || !next || wait <= 0 || !isCrowded(store)) { sentAt = Date.now(); return sent = next }
		// The last position always goes out: this runs again when the wait is over.
		timer ??= setTimeout(() => { timer = undefined; beat.update((n) => n + 1) }, wait)
		return { ...next, cursor: sent.cursor, camera: sent.camera, lastActivityTimestamp: sent.lastActivityTimestamp }
	}
}
