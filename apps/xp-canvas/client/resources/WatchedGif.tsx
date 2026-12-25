import { HTMLContainer, useImageOrVideoAsset, type Editor, type TLImageShape } from 'tldraw'

/**
 * Whether a GIF or an animated WebP can skip what only an editor needs. tldraw turns the first frame of each one into a PNG for people who
 * reduce motion, and reads its transparency to select through it: about 15 ms of blocked page per GIF, on every visit.
 */
export function isWatchedGif(editor: Editor, { props }: TLImageShape) {
	if (!editor.getIsReadonly() || props.crop || props.flipX || props.flipY || props.url || editor.user.getAnimationSpeed() === 0) return false
	const asset = props.assetId ? editor.getAsset(props.assetId) : undefined
	if (asset?.type !== 'image' || !asset.props.src) return false
	return asset.props.mimeType === 'image/gif' || asset.props.mimeType === 'image/webp' && asset.props.isAnimated
}

/** The same markup tldraw shows once a GIF has loaded. */
export function WatchedGif({ shape }: { shape: TLImageShape }) {
	const { w: width, h: height, assetId, altText } = shape.props
	const { url } = useImageOrVideoAsset({ shapeId: shape.id, assetId, width })
	return <HTMLContainer id={shape.id} style={{ overflow: 'hidden', width, height }}>
		<div className="tl-image-container" style={{ width, height }}>
			{url && <img className="tl-image" crossOrigin="anonymous" src={url} referrerPolicy="strict-origin-when-cross-origin" draggable={false} alt={altText} />}
		</div>
	</HTMLContainer>
}
