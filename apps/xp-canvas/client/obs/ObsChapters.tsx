import { useEffect, useRef, useState } from 'react'
import { computed, useEditor, useValue, type Computed, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { chapterFor, sectionTitle } from '../../shared/obs'
import { findSections, TITLED } from './sections'
import { useObsContext } from './useObs'
import './obs.css'

// Buttons are drawn at twice their CSS size in page space, so their text reads 12 px at 50% zoom; below a third it's too small.
const MIN_ZOOM = 1 / 3

const sectionCache = new WeakMap<Editor, Computed<ReturnType<typeof findSections>>>()
/** The «N · …» blocks of the current page, shared by the buttons and the live border. */
function sectionsOf(editor: Editor) {
	let sections = sectionCache.get(editor)
	if (!sections) {
		// Reading rich text is the expensive part; cached per shape, a pencil stroke only re-reads the stroke.
		const titles = editor.store.createComputedCache<string | null, TLShape>('obs section title', (shape) =>
			TITLED.has(shape.type) ? sectionTitle(editor.getShapeUtil(shape).getText(shape)) : null)
		// Listening only to the types that can be a block or a title: a pencil stroke changes neither.
		const candidates = [...TITLED].map((type) => editor.store.query.records('shape', () => ({ type: { eq: type as TLShape['type'] } })))
		sections = computed('obs sections', () => findSections(candidates.flatMap((shapes) => shapes.get())
			.filter((shape) => editor.getAncestorPageId(shape) === editor.getCurrentPageId() && (shape.type === 'geo' || shape.type === 'frame' || titles.get(shape.id)))
			.map((shape) => ({ id: shape.id, type: shape.type, title: titles.get(shape.id) ?? null, bounds: editor.getShapePageBounds(shape) ?? { x: 0, y: 0, w: 0, h: 0 } }))))
		sectionCache.set(editor, sections)
	}
	return sections
}

/** Leo's chapter buttons, one in the top-right corner of every «N · …» block. Part of the drawing: they zoom with their block. */
export function ObsChapters() {
	const editor = useEditor()
	const obs = useObsContext()
	const [pending, setPending] = useState<string | null>(null)
	const sections = useValue('obs section buttons', () => sectionsOf(editor).get(), [editor])
	const readable = useValue('obs buttons readable', () => editor.getZoomLevel() >= MIN_ZOOM, [editor])
	if (!obs || !readable) return null
	const { vista } = obs

	return <>{sections.map(({ id, title, bounds }) => {
		const chapter = vista.obs ? chapterFor(title, vista.titulos) : 0
		const live = vista.obs && chapter > 0 && vista.capitulo === chapter
		const missing = vista.obs && !chapter
		// The block already shows its title; the button only says what it does.
		const label = !vista.obs ? 'OBS sin conectar' : live ? 'En OBS' : missing ? 'OBS no tiene este' : 'OBS'
		return <button
			key={id}
			type="button"
			className="obs-chapter"
			style={{ left: bounds.x + bounds.w, top: bounds.y }}
			data-live={live || undefined}
			data-offline={!vista.obs || undefined}
			disabled={!vista.obs || missing || live || pending !== null}
			aria-busy={pending === id}
			title={!vista.obs ? 'Abre el dock de capítulos en OBS' : missing ? `Ningún capítulo del dock se llama «${title}»` : `Capítulo ${chapter} en OBS`}
			onPointerDown={(event) => { editor.markEventAsHandled(event); event.stopPropagation() }}
			onClick={() => {
				setPending(id)
				void obs.irA(chapter).finally(() => setPending(null))
			}}
		>
			<span className="obs-chapter__label">{label}</span>
		</button>
	})}</>
}

// Exit is ~20% faster than the draw-in's settle; must match .obs-border[data-leaving] in obs.css.
const BORDER_EXIT_MS = 180

/**
 * The live block's own border turns orange, for Leo only. A copy of tldraw's rendered stroke sits on top of it in the
 * OnTheCanvas layer, in page space, so it can't drift from the shape; the shape itself is never changed.
 */
export function ObsLiveBorder() {
	const editor = useEditor()
	const obs = useObsContext()
	const capitulo = obs?.vista.obs ? obs.vista.capitulo : 0
	const titulos = obs?.vista.obs ? obs.vista.titulos.join('\n') : ''
	const live = useValue('obs live blocks', () => capitulo
		? sectionsOf(editor).get().filter((section) => chapterFor(section.title, titulos.split('\n')) === capitulo).map((section) => section.id).join(' ') : '', [editor, capitulo, titulos])
	const [leaving, setLeaving] = useState<string[]>([])
	const previous = useRef('')
	useEffect(() => {
		const now = live.split(' ').filter(Boolean)
		const gone = previous.current.split(' ').filter((id) => id && !now.includes(id))
		previous.current = live
		if (!gone.length) return
		setLeaving((current) => [...current, ...gone])
		window.setTimeout(() => setLeaving((current) => current.filter((id) => !gone.includes(id))), BORDER_EXIT_MS)
	}, [live])
	const ids = live.split(' ').filter(Boolean)
	return <>
		{ids.map((id) => <LiveBorder key={id} id={id as TLShapeId} />)}
		{leaving.filter((id) => !ids.includes(id)).map((id) => <LiveBorder key={id} id={id as TLShapeId} leaving />)}
	</>
}

function LiveBorder({ id, leaving }: { id: TLShapeId; leaving?: boolean }) {
	const editor = useEditor()
	const shape = useValue('obs live shape', () => editor.getShape(id), [editor, id])
	const transform = useValue('obs live transform', () => editor.getShapePageTransform(id)?.toCssString(), [editor, id])
	const [stroke, setStroke] = useState<{ d: string[]; width: string } | null>(null)
	useEffect(() => {
		// tldraw draws the hand-made outline after the shape record changes; read it on the next frame.
		const frame = requestAnimationFrame(() => {
			const path = document.querySelector<SVGPathElement>(`.tl-shape[data-shape-id="${CSS.escape(id)}"] .tl-svg-container path[stroke]:not([stroke="none"])`)
			const d = path?.getAttribute('d')
			// The draw style is two passes around the shape; splitting them lets both trace the border together, as one stroke.
			setStroke(d ? { d: d.split(/(?=M )/).map((part) => part.trim()), width: path!.getAttribute('stroke-width') ?? '2' } : null)
		})
		return () => cancelAnimationFrame(frame)
	}, [id, shape])
	if (!shape || !stroke || !transform) return null
	const { w = 0, h = 0 } = shape.props as { w?: number; h?: number }
	return <div className="obs-border" data-leaving={leaving || undefined} style={{ transform, width: w, height: h }} aria-hidden="true">
		<svg className="tl-svg-container"><g>{stroke.d.map((d, i) => <path key={i} d={d} pathLength={1} strokeWidth={stroke.width} fill="none" />)}</g></svg>
	</div>
}

/** What's playing on stream, in the free space of the canvas header, for students who follow the class on the canvas. */
export function SongCard() {
	const obs = useObsContext()
	const song = obs?.vista.obs ? obs.vista.sonando : null
	if (!song) return null
	return <div className="obs-song-slot"><div className="obs-song" role="status" aria-label={`Suena ${song.titulo}${song.artista ? ` de ${song.artista}` : ''}`} key={`${song.titulo}\n${song.artista}`}>
		{song.portada
			? <img className="obs-song__cover" src={song.portada} alt="" referrerPolicy="no-referrer" />
			: <span className="obs-song__cover obs-song__cover--empty" aria-hidden="true">♪</span>}
		<span className="obs-song__text">
			<span className="obs-song__title">{song.titulo}</span>
			{song.artista && <span className="obs-song__artist">{song.artista}</span>}
		</span>
		<span className="obs-song__bars" aria-hidden="true"><i /><i /><i /></span>
	</div></div>
}
