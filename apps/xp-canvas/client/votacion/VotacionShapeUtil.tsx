import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { BaseBoxShapeUtil, HTMLContainer, createShapeId, useEditor, type Editor } from 'tldraw'
import { newRound, openVote, verdict, votacionShapeProps, votesText, VOTE_LABEL_MAX, VOTE_TITLE, VOTE_TITLE_MAX, type VotacionShape, type VoteChoice } from '../../shared/votacionShape'
import { Icon } from '../components/Icon'
import { Celebration } from '../questions/QuestionCelebrations'
import { loadQuestionSounds, playCorrect, playIncorrect } from '../questions/useQuestionSounds'
import { useVotacion } from './VotacionContext'
import './votacion.css'

// Medidas de diseño. La figura escala todo el contenido, así se ve igual a cualquier tamaño.
const WIDTH = 640
const HEIGHT = 400
const STAMP = { pass: 'Pasa a main', back: 'Regresa', tie: 'Empate' } as const
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export class VotacionShapeUtil extends BaseBoxShapeUtil<VotacionShape> {
	static override type = 'votacion' as const
	static override props = votacionShapeProps
	override getDefaultProps(): VotacionShape['props'] {
		return { w: WIDTH, h: HEIGHT, title: VOTE_TITLE, label: '', status: 'idle', round: crypto.randomUUID(), votes: 0, pass: 0, back: 0 }
	}
	override canEdit() { return false }
	override isAspectRatioLocked() { return true }
	override getText(shape: VotacionShape) { return [shape.props.title || VOTE_TITLE, shape.props.label].filter(Boolean).join('\n') }
	override getIndicatorPath(shape: VotacionShape) { const p = new Path2D(); p.roundRect(0, 0, shape.props.w, shape.props.h, 16 * shape.props.w / WIDTH); return p }
	override component(shape: VotacionShape) { return <Votacion shape={shape} /> }
	override toSvg(shape: VotacionShape) {
		return <g transform={`scale(${shape.props.w / WIDTH})`}>
			<rect width={WIDTH} height={HEIGHT} rx={16} fill="#fffdfa" stroke="#c9c5bc" />
			<text x={32} y={110} fontSize={48} fontWeight={700} fontFamily="system-ui, sans-serif" fill="#24231f">{shape.props.title || VOTE_TITLE}</text>
		</g>
	}
}

const VOTE_STATE = ['status', 'round', 'votes', 'pass', 'back'] as const
let fromCard = false

/**
 * Deshacer aplica registros completos: deshacer un movimiento anterior de la tarjeta le devolvía también su estado de
 * entonces, y la votación revelada volvía a lista sin forma de rehacerla. El estado de la votación solo cambia desde
 * los botones de la tarjeta o desde el servidor; cualquier otro cambio local conserva el que tenía.
 */
export function installVotacionGuard(editor: Editor) {
	return editor.sideEffects.registerBeforeChangeHandler('shape', (prev, next, source) => {
		if (fromCard || source !== 'user' || prev.type !== 'votacion' || next.type !== 'votacion') return next
		const before = prev as VotacionShape, after = next as VotacionShape
		if (VOTE_STATE.every((key) => before.props[key] === after.props[key])) return next
		return { ...after, props: { ...after.props, ...Object.fromEntries(VOTE_STATE.map((key) => [key, before.props[key]])) } }
	})
}

/** Pone una votación al centro de la vista, con un tamaño que se lee al zoom actual. */
export function insertVotacion(editor: Editor) {
	const id = createShapeId(), view = editor.getViewportPageBounds()
	const w = Math.max(WIDTH, view.w * 0.4), h = w * HEIGHT / WIDTH
	editor.markHistoryStoppingPoint('votación')
	editor.createShape<VotacionShape>({ id, type: 'votacion', x: view.center.x - w / 2, y: view.center.y - h / 2, props: { w, h } })
	editor.setCurrentTool('select').select(id)
}

function Votacion({ shape }: { shape: VotacionShape }) {
	const editor = useEditor()
	const { isTeacher, enabled, mine, vote, reveal } = useVotacion()
	const { title, label, status, round, votes, pass, back } = shape.props
	const saved = mine[shape.id]?.round === round ? mine[shape.id].choice : null
	// Mientras el voto viaja, el botón ya se ve elegido.
	const [sending, setSending] = useState<VoteChoice | null>(null)
	const chosen = sending ?? saved
	const [revealing, setRevealing] = useState(false)
	const [party, setParty] = useState<string | null>(null)
	const count = useRef<HTMLElement>(null)
	const previous = useRef({ votes, status, round })
	useEffect(() => { loadQuestionSounds() }, [])

	useEffect(() => {
		const before = previous.current
		previous.current = { votes, status, round }
		// Entra un voto nuevo: el número late.
		if (votes > before.votes && before.round === round && !reducedMotion()) {
			count.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: .35 }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3, .7, .3, 1)' })
		}
		// Se revela en vivo: suena y, si pasa, cae confeti. Quien abre el canvas después solo ve el resultado.
		if (status === 'revealed' && before.status === 'open' && before.round === round) {
			const result = verdict({ pass, back })
			// El sonido espera el golpe del sello, que cae después de las barras (votacion.css).
			const timer = window.setTimeout(() => {
				if (result === 'pass') { playCorrect(); setParty(`${shape.id}:${round}`) }
				if (result === 'back') playIncorrect()
			}, reducedMotion() ? 0 : 1080)
			return () => window.clearTimeout(timer)
		}
	}, [votes, status, round, pass, back, shape.id])
	useEffect(() => {
		if (!party) return
		const timer = window.setTimeout(() => setParty(null), 3600)
		return () => window.clearTimeout(timer)
	}, [party])

	// Abrir, editar y la nueva ronda viven en la figura para que todos los vean. No entran al historial: deshacer un
	// trazo no debe cerrar la votación. Funcionan aunque la figura esté bloqueada.
	const update = (props: Partial<VotacionShape['props']>) => {
		fromCard = true
		try { editor.run(() => editor.updateShape<VotacionShape>({ id: shape.id, type: 'votacion', props }), { history: 'ignore', ignoreShapeLock: true }) }
		finally { fromCard = false }
	}
	const stop = (event: { stopPropagation(): void }) => event.stopPropagation()
	const guard = { onPointerDown: stop, onTouchStart: stop, onTouchEnd: stop }
	const choose = async (choice: VoteChoice) => {
		if (sending || chosen === choice) return
		setSending(choice)
		try { await vote(shape, choice) } finally { setSending(null) }
	}
	const showReveal = async () => { setRevealing(true); try { await reveal(shape) } finally { setRevealing(false) } }

	const result = verdict({ pass, back })
	const total = Math.max(1, pass + back)
	const scale = shape.props.w / WIDTH

	return <HTMLContainer className="votacion" style={{ width: shape.props.w, height: shape.props.h }}>
		<div className="votacion__contenido" data-estado={status} data-resultado={status === 'revealed' ? result : undefined}
			style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}>
			<header className="votacion__cabeza">
				{isTeacher && status === 'idle'
					? <>
						<input className="votacion__etiqueta" value={label} maxLength={VOTE_LABEL_MAX} placeholder="PR #4 · Miguel" aria-label="Ronda o PR" {...guard}
							onKeyDown={(event) => { stop(event); if (event.key === 'Enter') event.currentTarget.blur() }} onChange={(event) => update({ label: event.target.value })} />
						<input className="votacion__titulo" value={title} maxLength={VOTE_TITLE_MAX} placeholder={VOTE_TITLE} aria-label="Título de la votación" {...guard}
							onKeyDown={(event) => { stop(event); if (event.key === 'Enter') event.currentTarget.blur() }} onChange={(event) => update({ title: event.target.value })} />
					</>
					: <>
						{label && <span className="votacion__etiqueta">{label}</span>}
						<h2 className="votacion__titulo">{title || VOTE_TITLE}</h2>
					</>}
			</header>

			<div className="votacion__cuerpo">
				{status === 'idle' && (isTeacher
					? <button type="button" className="votacion__boton" disabled={!enabled} {...guard} onClick={() => update(openVote())}><Icon name="play" size={18} />Abrir votación</button>
					: <p className="votacion__espera">La votación todavía no abre</p>)}

				{status === 'open' && <>
					<p className="votacion__conteo" data-grande={isTeacher}><b ref={count}>{votes}</b> {votesText(votes).replace(/^\d+ /, '')}</p>
					{isTeacher
						? <button type="button" className="votacion__boton" disabled={!enabled || revealing} {...guard} onClick={showReveal}><Icon name="eye" size={18} />Revelar</button>
						: <div className="votacion__opciones" role="group" aria-label="Tu voto">
							{(['pass', 'back'] as const).map((choice) => <button key={choice} type="button" className="votacion__opcion" data-opcion={choice} aria-pressed={chosen === choice} data-otra={chosen !== null && chosen !== choice}
								disabled={!enabled} {...guard} onClick={() => void choose(choice)}>
								<Icon name={choice === 'pass' ? 'check' : 'undo'} size={26} />{STAMP[choice]}
							</button>)}
						</div>}
				</>}

				{status === 'revealed' && <>
					<div className="votacion__barras">
						{(['pass', 'back'] as const).map((choice, index) => {
							const value = choice === 'pass' ? pass : back
							return <div key={choice} className="votacion__barra" data-opcion={choice} data-gana={result === choice} style={{ '--parte': value / total, '--orden': index } as CSSProperties}>
								<i />
								<span>{STAMP[choice]}{!isTeacher && saved === choice && <small> · tu voto</small>}</span>
								<b>{value}</b>
							</div>
						})}
					</div>
					<div className="votacion__sello" data-sello={result} role="status">{STAMP[result]}</div>
				</>}
			</div>
			{isTeacher && status === 'revealed' && <button type="button" className="votacion__icono" aria-label="Nueva ronda" title="Nueva ronda: borra los votos y deja la tarjeta lista para el siguiente PR" {...guard}
				onClick={() => update(newRound(crypto.randomUUID()))}><Icon name="rotate" size={20} /></button>}
		</div>
		{party && createPortal(<Celebration id={party} />, document.body)}
	</HTMLContainer>
}
