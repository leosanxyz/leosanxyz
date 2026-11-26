import { T } from '@tldraw/validate'
import type { TLShape } from '@tldraw/tlschema'

export const TIMER_MAX_MINUTES = 999
export const TIMER_PRESETS = [5, 10, 20, 40]
const MINUTE = 60_000

const millis = (min: number, max: number, message: string) => T.number.refine((value) => {
	if (value < min || value > max) throw new Error(message)
	return value
})

/**
 * Temporizador: cuenta regresiva que todos ven igual. La figura guarda cuándo termina, no cuánto falta:
 * cada navegador calcula el resto con la hora del servidor, así que no hay un mensaje por segundo.
 */
export const temporizadorShapeProps = {
	w: T.positiveNumber, h: T.positiveNumber,
	/** Duración elegida, en ms. */
	duration: millis(1000, TIMER_MAX_MINUTES * MINUTE, 'Duración inválida.'),
	/** Instante en que termina, en ms de la hora del servidor. 0 si no está corriendo. */
	endsAt: millis(0, Number.MAX_SAFE_INTEGER, 'Fecha inválida.'),
	/** Lo que faltaba al pausar, en ms. 0 si no está en pausa. */
	pausedLeft: millis(0, TIMER_MAX_MINUTES * MINUTE, 'Tiempo inválido.'),
}

type Props = { duration: number; endsAt: number; pausedLeft: number }
declare module '@tldraw/tlschema' {
	export interface TLGlobalShapePropsMap {
		temporizador: Props & { w: number; h: number }
	}
}
export type TemporizadorShape = TLShape<'temporizador'>

export type TimerState = 'ready' | 'running' | 'paused' | 'done'

/** Estado y ms que faltan en el instante `now`. Un reloj atrasado nunca muestra más que la duración. */
export function timerView({ duration, endsAt, pausedLeft }: Props, now: number): { state: TimerState; left: number } {
	if (endsAt) {
		const left = Math.min(duration, endsAt - now)
		return left > 0 ? { state: 'running', left } : { state: 'done', left: 0 }
	}
	return pausedLeft ? { state: 'paused', left: Math.min(duration, pausedLeft) } : { state: 'ready', left: duration }
}

/** «20:00», «120:00». Redondea hacia arriba: 00:00 aparece solo cuando ya terminó. */
export function timerText(left: number) {
	const seconds = Math.ceil(left / 1000)
	return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

/** Iniciar o seguir: corre lo que falte. Ya en cero no hace nada. */
export function startTimer(props: Props, now: number): Partial<Props> {
	const { state, left } = timerView(props, now)
	return state === 'ready' || state === 'paused' ? { endsAt: Math.round(now + left), pausedLeft: 0 } : {}
}

export function pauseTimer(props: Props, now: number): Partial<Props> {
	const { state, left } = timerView(props, now)
	return state === 'running' ? { endsAt: 0, pausedLeft: left } : {}
}

/** Vuelve al inicio, con otra duración si se indica. Devuelve `null` si los minutos no sirven. */
export function resetTimer(minutes?: number): Partial<Props> | null {
	if (minutes === undefined) return { endsAt: 0, pausedLeft: 0 }
	const duration = Math.round(minutes * MINUTE)
	return Number.isFinite(duration) && duration >= 1000 && minutes <= TIMER_MAX_MINUTES ? { duration, endsAt: 0, pausedLeft: 0 } : null
}
