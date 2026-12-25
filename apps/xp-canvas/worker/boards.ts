import { type IRequest } from 'itty-router'
import { type Board, boardOpenFor, isBoardId } from '../shared/boards'
import { type CanvasEnv, isSameOrigin, requestCanEdit } from './access'
import { getPortalSession, portalEnabled } from './portalAuth'

export function catalog(env: CanvasEnv) {
	return env.BOARD_CATALOG.get(env.BOARD_CATALOG.idFromName('library'))
}

export async function readBoard(env: CanvasEnv, id: string): Promise<Board | null> {
	if (!isBoardId(id)) return null
	const response = await catalog(env).fetch(`http://catalog/api/boards/${id}`)
	return response.ok ? response.json<Board>() : null
}

const requestBoards = new WeakMap<Headers, { id: string; board: Promise<Board | null> }>()
/** `readBoard` once per request: it starts together with the session, and whoever asks later gets the same answer. */
export function requestBoard(request: Request, env: CanvasEnv, id: string) {
	let read = requestBoards.get(request.headers)
	if (read?.id !== id) {
		read = { id, board: readBoard(env, id) }
		// Nobody may be waiting yet when it fails; whoever asks for it still sees the error.
		read.board.catch(() => {})
		requestBoards.set(request.headers, read)
	}
	return read.board
}

export async function handleLibraryRequest(request: IRequest, env: CanvasEnv) {
	if (!(await requestCanEdit(request, env)) || (request.method !== 'GET' && !isSameOrigin(request))) {
		return Response.json({ error: 'Necesitas acceso de edición.' }, { status: 403 })
	}
	const body = request.method === 'GET' ? undefined : await request.text()
	const response = await catalog(env).fetch(request.url, { method: request.method, headers: request.headers, body })
	if (portalEnabled(env) && response.ok && request.method === 'PATCH' && request.params.boardId && patchAffectsAccess(body)) {
		await env.TLDRAW_DURABLE_OBJECT.get(env.TLDRAW_DURABLE_OBJECT.idFromName(request.params.boardId)).revalidatePortalSessions()
	}
	// Deleting a folder trashes its canvases, so students watching them must be disconnected too.
	if (portalEnabled(env) && response.ok && request.method === 'DELETE' && request.params.folderId) {
		const { trashed } = await response.clone().json<{ trashed: string[] }>()
		await Promise.all(trashed.map((id) => env.TLDRAW_DURABLE_OBJECT.get(env.TLDRAW_DURABLE_OBJECT.idFromName(id)).revalidatePortalSessions()))
	}
	const result = new Response(response.body, response)
	result.headers.set('cache-control', 'no-store')
	return result
}

/** Only trashing changes who may read a board. Renames, moves and thumbnail touches do not. */
export function patchAffectsAccess(body: string | undefined) {
	try { return 'trashed' in JSON.parse(body ?? '') }
	catch { return true }
}

export async function handleBoardRequest(request: IRequest, env: CanvasEnv) {
	const board = await requestBoard(request, env, request.params.boardId)
	const role = portalEnabled(env) ? (await getPortalSession(request, env))?.user.role : undefined
	if (!board || !boardOpenFor(board, role)) return Response.json({ error: 'Este canvas no está disponible.' }, { status: 404 })
	return Response.json(board, { headers: { 'cache-control': 'no-store' } })
}

export async function handleThumbnail(request: IRequest, env: CanvasEnv) {
	const id = request.params.boardId
	const board = await requestBoard(request, env, id)
	// A trashed personal canvas keeps its preview for the owner's trash and the teacher's view of the student.
	if (!board || board.trashedAt && !board.ownerId) return new Response(null, { status: 404 })
	const key = `boards/${id}/thumbnail.png`
	if (request.method === 'GET') {
		const image = await env.TLDRAW_BUCKET.get(key)
		if (!image) return new Response(null, { status: 404 })
		const headers = { etag: image.httpEtag, 'cache-control': portalEnabled(env) ? 'private, no-cache' : 'public, max-age=60' }
		if (request.headers.get('if-none-match')?.replace(/^W\//, '') === image.httpEtag) {
			await image.body.cancel()
			return new Response(null, { status: 304, headers })
		}
		// Agent-drawn canvases may carry a server-made SVG until a browser saves the PNG preview.
		const svg = image.httpMetadata?.contentType === 'image/svg+xml'
		return new Response(image.body, { headers: { ...headers, 'content-type': svg ? 'image/svg+xml' : 'image/png', 'x-content-type-options': 'nosniff', ...(svg ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } : {}) } })
	}
	// portalGate already let through only the teacher or the owner of a personal canvas.
	if (!isSameOrigin(request) || !(await requestCanEdit(request, env) || board.ownerId && portalEnabled(env))) return new Response(null, { status: 403 })
	const size = Number(request.headers.get('content-length'))
	if (!size || size > 512 * 1024 || request.headers.get('content-type') !== 'image/png') return new Response(null, { status: 400 })
	const bytes = new Uint8Array(await request.arrayBuffer())
	if (bytes.length !== size || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return new Response(null, { status: 400 })
	await env.TLDRAW_BUCKET.put(key, bytes, { httpMetadata: { contentType: 'image/png' } })
	await catalog(env).fetch(`http://catalog/api/boards/${id}`, { method: 'PATCH', body: JSON.stringify({ thumbnail: true }) })
	return new Response(null, { status: 204 })
}
