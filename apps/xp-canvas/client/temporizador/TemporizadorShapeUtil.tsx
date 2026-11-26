import { useEffect, useReducer, useState, type CSSProperties } from 'react'
import { BaseBoxShapeUtil, HTMLContainer, createShapeId, useEditor, useValue, type Editor } from 'tldraw'
import { pauseTimer, resetTimer, startTimer, temporizadorShapeProps, timerText, timerView, TIMER_MAX_MINUTES, TIMER_PRESETS, type TemporizadorShape } from '../../shared/temporizadorShape'
import { Icon } from '../components/Icon'
import { serverNow, syncServerClock } from './serverClock'
import './temporizador.css'

// Medidas de diseño. La figura escala todo el contenido, así se ve igual a cualquier tamaño.
const WIDTH = 640
const HEIGHT = 400
const MINUTE = 60_000

export class TemporizadorShapeUtil extends BaseBoxShapeUtil<TemporizadorShape> {
	static override type = 'temporizador' as const
	static override props = temporizadorShapeProps
	override getDefaultProps(): TemporizadorShape['props'] {
		return { w: WIDTH, h: HEIGHT, duration: 20 * MINUTE, endsAt: 0, pausedLeft: 0 }
	}
	override canEdit() { return false }
	override isAspectRatioLocked() { return true }
	override getText(shape: TemporizadorShape) { return `Temporizador ${timerText(timerView(shape.props, serverNow()).left)}` }
	override getIndicatorPath(shape: TemporizadorShape) { const p = new Path2D(); p.roundRect(0, 0, shape.props.w, shape.props.h, 16 * shape.props.w / WIDTH); return p }
	override component(shape: TemporizadorShape) { return <Temporizador shape={shape} /> }
	override toSvg(shape: TemporizadorShape) {
		const { state, left } = timerView(shape.props, serverNow())
		const done = state === 'done'
		return <g transform={`scale(${shape.props.w / WIDTH})`}>
			<rect width={WIDTH} height={HEIGHT} rx={16} fill={done ? '#e9694f' : '#ffc54a'} stroke={done ? '#c9513a' : '#c9c5bc'} />
			<text x={WIDTH / 2} y={HEIGHT / 2} dy=".35em" textAnchor="middle" fontSize={170} fontWeight={700} fontFamily="system-ui, sans-serif" fill={done ? '#fffdfa' : '#24231f'}>{timerText(left)}</text>
		</g>
	}
}

/** Pone un temporizador al centro de la vista, con un tamaño que se lee al zoom actual. */
export function insertTemporizador(editor: Editor) {
	const id = createShapeId(), view = editor.getViewportPageBounds()
	const w = Math.max(WIDTH, view.w * 0.4), h = w * HEIGHT / WIDTH
	editor.markHistoryStoppingPoint('temporizador')
	editor.createShape<TemporizadorShape>({ id, type: 'temporizador', x: view.center.x - w / 2, y: view.center.y - h / 2, props: { w, h } })
	editor.setCurrentTool('select').select(id)
}

function Temporizador({ shape }: { shape: TemporizadorShape }) {
	const editor = useEditor()
	// Lo controla quien puede escribir en el canvas. El servidor descarta los cambios de un alumno.
	const canControl = useValue('temporizador control', () => !editor.getIsReadonly(), [editor])
	const [, rerender] = useReducer((n: number) => n + 1, 0)
	useEffect(() => { void syncServerClock().then(rerender) }, [])

	const { duration } = shape.props
	const { state, left } = timerView(shape.props, serverNow())
	// Vuelve a dibujar justo cuando cambia el segundo que se muestra.
	useEffect(() => {
		if (state !== 'running') return
		const timer = window.setTimeout(rerender, (left % 1000 || 1000) + 15)
		return () => window.clearTimeout(timer)
	})

	// Funciona aunque la figura esté bloqueada para no moverla por accidente.
	const update = (props: Partial<TemporizadorShape['props']> | null) => {
		if (props) editor.run(() => editor.updateShape<TemporizadorShape>({ id: shape.id, type: 'temporizador', props }), { ignoreShapeLock: true })
	}
	// Cada botón es un paso propio del historial. Si se guardara fuera de él, deshacer un movimiento anterior de la figura
	// le devolvería también el estado de entonces y la cuenta se perdería sin poder rehacerla.
	const mark = () => editor.markHistoryStoppingPoint('temporizador')
	const act = (props: Partial<TemporizadorShape['props']> | null) => { mark(); update(props) }
	const minutes = duration / MINUTE
	const preset = TIMER_PRESETS.indexOf(minutes)
	const [draft, setDraft] = useState<string | null>(null)
	const stop = (event: { stopPropagation(): void }) => event.stopPropagation()
	const guard = { onPointerDown: stop, onTouchStart: stop, onTouchEnd: stop }

	const text = timerText(left)
	// El nivel baja de forma continua: apunta a donde estará al siguiente segundo.
	const level = state === 'running' ? Math.max(0, left - 1000) / duration : left / duration
	const scale = shape.props.w / WIDTH

	return <HTMLContainer className="temporizador" style={{ width: shape.props.w, height: shape.props.h }}>
		<div className="temporizador__contenido" data-estado={state} data-poco={state !== 'ready' && left <= MINUTE && duration > MINUTE}
			style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})`, '--nivel': level } as CSSProperties}>
			<i className="temporizador__halo" />
			<div className="temporizador__tarjeta">
				<i className="temporizador__nivel" />
				<div className="temporizador__tiempo" data-largo={text.length > 5} role="timer" aria-label={`Faltan ${text}`}>
					{[...text].map((char, i) => <span key={i} data-puntos={char === ':'}>{char}</span>)}
				</div>
				{canControl && <div className="temporizador__controles">
					{state === 'ready' && <div className="temporizador__duracion" role="group" aria-label="Duración en minutos" style={{ '--elegida': preset < 0 ? TIMER_PRESETS.length : preset } as CSSProperties}>
						<i />
						{TIMER_PRESETS.map((option) => <button key={option} type="button" aria-pressed={option === minutes} {...guard} onClick={() => { setDraft(null); act(resetTimer(option)) }}>{option}</button>)}
						<input inputMode="decimal" maxLength={5} placeholder="min" aria-label="Otra duración en minutos" data-elegida={preset < 0}
							value={draft ?? (preset < 0 ? String(Math.round(minutes * 100) / 100) : '')} {...guard} onKeyDown={(event) => { stop(event); if (event.key === 'Enter') event.currentTarget.blur() }}
							onChange={(event) => { setDraft(event.target.value); update(resetTimer(Math.min(TIMER_MAX_MINUTES, Number(event.target.value.replace(',', '.'))))) }}
							onFocus={mark} onBlur={() => setDraft(null)} />
					</div>}
					{(state === 'ready' || state === 'paused') && <button type="button" className="temporizador__boton" {...guard} onClick={() => act(startTimer(shape.props, serverNow()))}><Icon name="play" size={18} />{state === 'ready' ? 'Iniciar' : 'Seguir'}</button>}
					{state === 'running' && <button type="button" className="temporizador__icono" aria-label="Pausar" title="Pausar" {...guard} onClick={() => act(pauseTimer(shape.props, serverNow()))}><Icon name="pause" size={20} /></button>}
					{(state === 'paused' || state === 'done') && <button type="button" className="temporizador__icono" aria-label="Reiniciar" title="Reiniciar" {...guard} onClick={() => act(resetTimer())}><Icon name="rotate" size={20} /></button>}
				</div>}
			</div>
		</div>
	</HTMLContainer>
}
