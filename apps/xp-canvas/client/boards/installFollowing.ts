import { react, unsafe__withoutCapture, type Editor } from 'tldraw'

/** tldraw waits 64 ms, less than a slow laptop takes between two steps, so it would redraw everything after each one. */
const SETTLE_MS = 300

/**
 * While the camera moves, tldraw keeps shapes at the sharpness they had and redraws them once it stops. But a follower's
 * camera is read straight from the other person's presence and never counts as moving, so each step of their zoom
 * redrew every shape on the page. This marks it as moving, like the follower's own zoom.
 */
export function installFollowing(editor: Editor) {
	// Private in tldraw's types; `setCamera` does the same after each move.
	const camera = editor as unknown as { _tickCameraState(): void; _cameraStateTimeoutRemaining: number }
	return react('following camera', () => {
		editor.getCamera()
		unsafe__withoutCapture(() => {
			if (!editor.getInstanceState().followingUserId) return
			camera._tickCameraState()
			camera._cameraStateTimeoutRemaining = SETTLE_MS
		})
	})
}
