import { EditorAtom, type Editor, type TLShapeId, uniqueId, useEditor, useValue, type VecLike } from 'tldraw'
import { getFileMime } from '../../shared/resources'
import { insertedSize } from './insertResource'
import './resources.css'

type Incoming = { key: string; src: string; x: number; y: number; w: number; h: number; shapeId?: TLShapeId }
const incoming = new EditorAtom<Incoming[]>('incoming images', () => [])
// A shape off screen may never load its image.
const LOAD_LIMIT_MS = 10_000

/** Shows an image where it will land while it uploads. It is only on this screen: the canvas gets nothing until the file is saved. */
export function showIncoming(editor: Editor, file: File, center: VecLike) {
	const key = uniqueId(), src = URL.createObjectURL(file), image = new Image()
	let over = false
	image.onload = () => {
		if (over) return
		const { w, h } = insertedSize({ w: image.naturalWidth, h: image.naturalHeight })
		incoming.update(editor, (items) => [...items, { key, src, x: center.x - w / 2, y: center.y - h / 2, w, h }])
	}
	if (getFileMime(file).startsWith('image/')) image.src = src
	function remove() {
		if (over) return
		over = true
		URL.revokeObjectURL(src)
		incoming.update(editor, (items) => items.filter((item) => item.key !== key))
	}
	/** The shape is on the canvas but still has to download its file, so this stays on top until it has. */
	function landed(shapeId?: TLShapeId) {
		if (!shapeId) return remove()
		incoming.update(editor, (items) => items.map((item) => item.key === key ? { ...item, shapeId } : item))
		const limit = performance.now() + LOAD_LIMIT_MS
		requestAnimationFrame(function check() {
			const loaded = document.querySelector<HTMLImageElement>(`.tl-shape[data-shape-id="${CSS.escape(shapeId)}"] img`)
			if (loaded?.complete && loaded.naturalWidth || !image.src || editor.isDisposed || !editor.getShape(shapeId) || performance.now() > limit) remove()
			else requestAnimationFrame(check)
		})
	}
	return { landed, remove }
}

export function IncomingImages() {
	const editor = useEditor()
	const items = useValue('incoming images', () => incoming.get(editor), [editor])
	return <>{items.map((item) => <IncomingImage key={item.key} item={item} />)}</>
}

function IncomingImage({ item }: { item: Incoming }) {
	const editor = useEditor()
	const place = useValue('incoming place', () => item.shapeId ? editor.getShapePageBounds(item.shapeId) : item, [editor, item])
	if (!place) return null
	return <img className="incoming-image" src={item.src} alt="" aria-hidden="true" draggable={false} data-saved={item.shapeId ? '' : undefined}
		style={{ transform: `translate(${place.x}px, ${place.y}px)`, width: place.w, height: place.h }} />
}
