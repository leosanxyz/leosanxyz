/** Skullet's shimmer never ends, and the browser keeps animating a shape after it leaves the page. */
export function stopShimmer(element: HTMLElement) {
	const animations = element.getAnimations({ subtree: true })
	for (const layer of element.querySelectorAll('[skullet-layer]')) animations.push(...layer.shadowRoot?.getAnimations() ?? [])
	for (const animation of animations) animation.cancel()
}
