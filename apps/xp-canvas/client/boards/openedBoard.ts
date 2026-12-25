import { isBoardId, type Board } from '../../shared/boards'
import { boardRequest } from './api'

const request = (id: string, signal?: AbortSignal) => boardRequest<Board>(`boards/${id}`, 'GET', undefined, signal)

/** The canvas in the address the page was opened with, if any. */
export const openedBoardId = (path: string) => {
	const id = /^\/board\/([^/]+)\/?$/.exec(path)?.[1]
	return id && isBoardId(id) ? id : null
}

let early: { id: string; board: Promise<Board> } | null = null

/** Asks for the canvas while its code and the session are still on their way, instead of after them. */
export function requestEarly(id: string) {
	early = { id, board: request(id) }
	early.board.catch(() => { /* Without a session yet, `requestBoard` asks again. */ })
}

export function requestBoard(id: string, signal: AbortSignal): Promise<Board> {
	const first = early?.id === id ? early.board : null
	early = null
	return first ? first.catch(() => request(id, signal)) : request(id, signal)
}
