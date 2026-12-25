import { DefaultCanvas, type TLCanvasComponentProps } from 'tldraw'
import { useShapesInView } from './ShapesInView'

/** Shapes that only draw themselves. The class's own shapes react to events, so they are always mounted. */
const PASSIVE = new Set(['draw', 'highlight', 'geo', 'text', 'arrow', 'line', 'note', 'image', 'frame', 'group'])

/** For a student who watches a class. */
export function WatchingCanvas(props: TLCanvasComponentProps) {
	useShapesInView(PASSIVE)
	return <DefaultCanvas {...props} />
}
