import { InMemorySyncStorage } from '@tldraw/sync-core'
import type { TLRecord } from '@tldraw/tlschema'
import { describe, expect, it } from 'vitest'
import { documentReferencesAsset } from './portalPresence'
import { UploadReferences } from './uploadReferences'

const upload = (n: number) => `test-upload-${String(n).padStart(4, '0')}`
const asset = (n: number, props: object, meta: object = {}) => ({ id: `asset:${n}`, typeName: 'asset', type: 'image', props, meta }) as unknown as TLRecord

function room() {
	const storage = new InMemorySyncStorage<TLRecord>(), references = new UploadReferences(storage)
	return { storage, references, write: (fn: Parameters<typeof storage.transaction<void>>[0]) => storage.transaction(fn) }
}

describe('upload references', () => {
	it('only accepts exact paths, including nested previews, never substring matches', () => {
		const { references, write } = room(), id = upload(1)
		const accepts = (record: TLRecord) => { write((store) => store.set(record.id, record)); return references.allows(id) }
		expect(accepts(asset(1, { src: `/api/uploads/${id}` }))).toBe(true)
		expect(accepts(asset(1, {}, { previewSrc: `https://previous-host.test/api/uploads/${id}?v=1#t=2` }))).toBe(true)
		expect(accepts(asset(1, { nested: [{ src: `api/./uploads/${id}` }] }))).toBe(true)
		for (const src of [`/api/uploads/${id}-other`, `/api/uploads/${id}/`, `/api/other/${id}`, `ver /api/uploads/${id}`, `/api/uploads/${id.slice(0, -1)}`, null]) expect(accepts(asset(1, { src }))).toBe(false)
	})
	it('follows the document as files are added, replaced and removed', () => {
		const { references, write } = room()
		expect(references.allows(upload(1))).toBe(false)
		write((store) => { store.set('asset:1', asset(1, { src: `/api/uploads/${upload(1)}` })); store.set('asset:2', asset(2, { src: `/api/uploads/${upload(1)}` })) })
		expect(references.allows(upload(1))).toBe(true)
		write((store) => store.delete('asset:1'))
		expect(references.allows(upload(1))).toBe(true)
		write((store) => store.set('asset:2', asset(2, { src: `/api/uploads/${upload(2)}` })))
		expect([references.allows(upload(1)), references.allows(upload(2))]).toEqual([false, true])
	})
	it('gives the same answer as reading the whole document after any sequence of edits', () => {
		const { storage, references, write } = room()
		let seed = 7
		const random = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below }
		for (let step = 0; step < 400; step++) {
			write((store) => {
				for (let i = random(4); i >= 0; i--) {
					const n = random(12)
					if (random(3) === 0) store.delete(`asset:${n}`)
					else store.set(`asset:${n}`, asset(n, { src: random(5) ? `/api/uploads/${upload(random(9))}` : 'sin archivo' }, random(4) ? {} : { previewSrc: `/api/uploads/${upload(random(9))}` }))
				}
			})
			const documents = storage.getSnapshot().documents
			if (random(3)) for (let n = 0; n < 9; n++) expect(references.allows(upload(n))).toBe(documentReferencesAsset(documents, upload(n)))
		}
	})
	it('reads one record to allow a file, and the whole document (50 files, a page and its settings) before refusing it', () => {
		const { storage, references, write } = room()
		write((store) => { for (let n = 0; n < 50; n++) store.set(`asset:${n}`, asset(n, { src: `/api/uploads/${upload(n)}` })) })
		references.allows(upload(0))
		let read = 0
		const transaction = storage.transaction.bind(storage)
		storage.transaction = ((fn: (store: object) => unknown) => transaction((store) => fn(new Proxy(store, { get: (target, key) => {
			const value = Reflect.get(target, key)
			return typeof value !== 'function' ? value : key === 'values' ? function* () { for (const record of target.values()) { read++; yield record } } : (...args: unknown[]) => { if (key === 'get') read++; return value.apply(target, args) }
		} })))) as typeof storage.transaction
		expect([references.allows(upload(30)), read]).toEqual([true, 1])
		read = 0
		expect([references.allows(upload(99)), read]).toEqual([false, 52])
	})
	it('never allows a file because of a wrong index', () => {
		const { references, write } = room()
		write((store) => store.set('asset:1', asset(1, { src: 'sin archivo' })))
		references.allows(upload(1))
		;(references as unknown as { byRecord: Map<string, Set<string>> }).byRecord.set('asset:1', new Set([upload(1)])).set('asset:ausente', new Set([upload(1)]))
		expect(references.allows(upload(1))).toBe(false)
	})
})
