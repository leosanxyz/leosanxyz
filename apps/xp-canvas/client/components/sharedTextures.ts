import { Mesh, type Material, type Object3D, type Texture, type WebGLRenderer } from 'three'

/**
 * three shares one small lighting table among all renderers, and `renderer.dispose()` leaves each one subscribed to it.
 * That subscription keeps the WebGL context, its canvas and the whole closed board in memory. Disposing the table drops
 * it; renderers still on screen upload the table again on their next frame. Call it before disposing the materials.
 */
export function releaseSharedTextures(renderer: WebGLRenderer, scene: Object3D) {
	scene.traverse((object) => {
		if (!(object instanceof Mesh)) return
		for (const material of [object.material].flat() as Material[]) {
			const { uniforms } = renderer.properties.get(material) as { uniforms?: { dfgLUT?: { value: Texture | null } } }
			uniforms?.dfgLUT?.value?.dispose()
		}
	})
}
