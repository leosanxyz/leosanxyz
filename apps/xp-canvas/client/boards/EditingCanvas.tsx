import { DefaultCanvas, type TLCanvasComponentProps } from 'tldraw'
import { useShapesInView } from './ShapesInView'

/** What piles up while writing by hand. Everything else can be typed in, bound or looked up in the page, so it stays mounted. */
const STROKES = new Set(['draw', 'highlight'])

/** Writing on a full canvas costs what is in view, not the whole page. */
export function EditingCanvas(props: TLCanvasComponentProps) {
	useShapesInView(STROKES)
	return <DefaultCanvas {...props} />
}
