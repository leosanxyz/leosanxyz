import { describe, expect, it } from 'vitest'
import type { Resource } from '../../shared/resources'
import { mergePage } from './rememberedLibrary'

const file = (id: string, name = id): Resource => ({ id, name, kind: 'image', src: `/api/uploads/${id}`, mimeType: 'image/gif', size: 1, w: 1, h: 1, createdAt: '' })
const names = (items: Resource[]) => items.map((item) => item.name)

describe('remembered library', () => {
	it('keeps what was on screen while the pages arrive and refreshes it in place', () => {
		expect(names(mergePage([file('a'), file('b')], [file('b', 'nuevo'), file('c')], new Set(), false))).toEqual(['a', 'nuevo', 'c'])
	})
	it('forgets what the server no longer has only when the last page arrives', () => {
		const seen = new Set<string>()
		const first = mergePage([file('a'), file('borrado'), file('b')], [file('a')], seen, false)
		expect(names(first)).toEqual(['a', 'borrado', 'b'])
		expect(names(mergePage(first, [file('b')], seen, true))).toEqual(['a', 'b'])
	})
	it('keeps a file uploaded while the pages were arriving', () => {
		const seen = new Set(['recien'])
		expect(names(mergePage([file('recien'), file('a')], [file('a')], seen, true))).toEqual(['recien', 'a'])
	})
})
