import type { TLSyncStorage } from '@tldraw/sync-core'
import type { TLRecord } from '@tldraw/tlschema'
import { documentReferencesAsset } from './portalPresence'

/** Adds the id of every uploaded file mentioned anywhere in the value. */
function collectUploads(value: unknown, ids: Set<string>) {
	if (typeof value === 'string') {
		try {
			const id = /^\/api\/uploads\/([a-zA-Z0-9_-]{12,64})$/.exec(new URL(value, 'https://canvas.invalid').pathname)?.[1]
			if (id) ids.add(id)
		} catch { /* Not a URL. */ }
	} else if (value && typeof value === 'object') for (const item of Object.values(value)) collectUploads(item, ids)
}

/**
 * Where a document mentions each uploaded file. It reads only the records changed since the last question, so students can
 * load a canvas while the teacher draws on it. It only says where to look: `documentReferencesAsset` decides, on the
 * current record, and on the whole document before refusing.
 */
export class UploadReferences {
	private clock = -1
	private readonly byRecord = new Map<string, Set<string>>()

	constructor(private readonly storage: TLSyncStorage<TLRecord>) {}

	allows(uploadId: string): boolean {
		this.storage.transaction((store) => {
			const changes = store.getChangesSince(this.clock)
			if (!changes) return
			if (changes.wipeAll) this.byRecord.clear()
			for (const id of changes.diff.deletes) this.byRecord.delete(id)
			for (const [id, change] of Object.entries(changes.diff.puts)) {
				const ids = new Set<string>()
				collectUploads(Array.isArray(change) ? change[1] : change, ids)
				if (ids.size) this.byRecord.set(id, ids)
				else this.byRecord.delete(id)
			}
			this.clock = store.getClock()
		})
		return this.storage.transaction((store) => {
			for (const [id, ids] of this.byRecord) if (ids.has(uploadId) && documentReferencesAsset(store.get(id), uploadId)) return true
			for (const record of store.values()) if (documentReferencesAsset(record, uploadId)) return true
			return false
		}).result
	}
}
