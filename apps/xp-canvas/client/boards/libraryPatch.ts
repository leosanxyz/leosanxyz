import type { BoardLibrary } from '../../shared/boards'

/** The library as it will be once the server accepts this change, so the page can show it at once. `path` is the one sent to the server. */
export function patchLibrary(library: BoardLibrary, path: string, change: object): BoardLibrary {
	const [kind, id] = path.split('/'), { trashed, ...fields } = change as { trashed?: boolean }
	const edit = <T extends { id: string }>(items: T[]) => items.map((item) => item.id === id ? { ...item, ...fields, ...trashed !== undefined && { trashedAt: trashed ? Date.now() : null } } : item)
	return kind === 'folders' ? { ...library, folders: edit(library.folders) } : { ...library, boards: edit(library.boards) }
}

/** Puts back the one board or folder that a refused change touched. */
export function restoreInLibrary(library: BoardLibrary, before: BoardLibrary, path: string): BoardLibrary {
	const [, id] = path.split('/'), back = <T extends { id: string }>(items: T[], old: T[]) => items.map((item) => item.id === id ? old.find((candidate) => candidate.id === id) ?? item : item)
	return { boards: back(library.boards, before.boards), folders: back(library.folders, before.folders) }
}
