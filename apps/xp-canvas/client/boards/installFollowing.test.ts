import { atom, Editor, type TLCamera } from 'tldraw'
import { describe, expect, it, vi } from 'vitest'
import { installFollowing } from './installFollowing'

function room(followingUserId: string | null) {
	const camera = atom('camera', { x: 0, y: 0, z: 1 } as TLCamera), moved = vi.fn(), following = { followingUserId }
	const editor = { getCamera: () => camera.get(), getInstanceState: () => following, _tickCameraState: moved, _cameraStateTimeoutRemaining: 0 }
	const stop = installFollowing(editor as unknown as Editor)
	moved.mockClear()
	return { editor, moved, following, stop, zoom: (z: number) => camera.set({ ...camera.get(), z }) }
}

describe('the camera of someone who follows', () => {
	it('counts as moving with each step of the other person', () => {
		const { editor, moved, zoom } = room('user:teacher')
		zoom(1.1); zoom(1.2)
		expect(moved).toHaveBeenCalledTimes(2)
		expect(editor._cameraStateTimeoutRemaining).toBe(300)
	})
	it('is left alone when nobody is followed, or after leaving', () => {
		const alone = room(null)
		alone.zoom(1.1)
		expect(alone.moved).not.toHaveBeenCalled()
		const gone = room('user:teacher')
		gone.stop(); gone.zoom(1.1)
		expect(gone.moved).not.toHaveBeenCalled()
	})
	it('uses parts tldraw still has', () => {
		expect(Editor.prototype).toHaveProperty('_tickCameraState')
		expect(Editor.toString() + Object.getOwnPropertyDescriptor(Editor.prototype, '_tickCameraState')?.value).toContain('_cameraStateTimeoutRemaining')
	})
})
