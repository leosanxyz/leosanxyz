import { describe, expect, it } from 'vitest'
import type { Board, BoardLibrary } from '../../shared/boards'
import { patchLibrary, restoreInLibrary } from './libraryPatch'

const board = (id: string): Board => ({ id, name: id, folderId: null, favorite: false, createdAt: 1, updatedAt: 1, thumbnailAt: null, trashedAt: null })
const library: BoardLibrary = { boards: [board('one'), board('two')], folders: [{ id: 'unit', name: 'Unidad', parentId: null }] }

describe('showing a change before the server answers', () => {
	it('changes only that board', () => {
		const next = patchLibrary(library, 'boards/two', { favorite: true, folderId: 'unit' })
		expect(next.boards[1]).toMatchObject({ favorite: true, folderId: 'unit' })
		expect(next.boards[0]).toBe(library.boards[0])
		expect(next.folders).toBe(library.folders)
	})
	it('turns `trashed` into the date the server would save', () => {
		const gone = patchLibrary(library, 'boards/one', { trashed: true })
		expect(gone.boards[0].trashedAt).toBeGreaterThan(0)
		expect(gone.boards[0]).not.toHaveProperty('trashed')
		expect(patchLibrary(gone, 'boards/one', { trashed: false }).boards[0].trashedAt).toBeNull()
	})
	it('renames a folder', () => {
		expect(patchLibrary(library, 'folders/unit', { name: 'Unidad 1' }).folders[0].name).toBe('Unidad 1')
	})
	it('puts back a refused change and keeps the others', () => {
		const later = patchLibrary(patchLibrary(library, 'boards/one', { favorite: true }), 'boards/two', { name: 'Clase 2' })
		const restored = restoreInLibrary(later, library, 'boards/one')
		expect(restored.boards.map(({ favorite, name }) => [favorite, name])).toEqual([[false, 'one'], [false, 'Clase 2']])
	})
})
