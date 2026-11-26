import { describe, expect, it } from 'vitest'
import { pauseTimer, resetTimer, startTimer, temporizadorShapeProps, timerText, timerView } from './temporizadorShape'

const MINUTE = 60_000
const ready = { duration: 20 * MINUTE, endsAt: 0, pausedLeft: 0 }
const NOW = 1_800_000_000_000

describe('temporizador', () => {
	it('empieza listo con la duración completa', () => {
		expect(timerView(ready, NOW)).toEqual({ state: 'ready', left: 20 * MINUTE })
	})

	it('corre contra el instante final, sin importar cuándo se mire', () => {
		const running = { ...ready, ...startTimer(ready, NOW) }
		expect(running.endsAt).toBe(NOW + 20 * MINUTE)
		expect(timerView(running, NOW + 7 * MINUTE)).toEqual({ state: 'running', left: 13 * MINUTE })
		// Quien abre el canvas a media cuenta parte de los mismos datos.
		expect(timerView(running, NOW + 19 * MINUTE + 59_000)).toEqual({ state: 'running', left: 1000 })
	})

	it('se queda en cero al terminar', () => {
		const running = { ...ready, ...startTimer(ready, NOW) }
		expect(timerView(running, NOW + 20 * MINUTE)).toEqual({ state: 'done', left: 0 })
		expect(timerView(running, NOW + 3 * 60 * MINUTE)).toEqual({ state: 'done', left: 0 })
		expect(startTimer(running, NOW + 21 * MINUTE)).toEqual({})
	})

	it('pausa, guarda lo que faltaba y sigue desde ahí', () => {
		const running = { ...ready, ...startTimer(ready, NOW) }
		const paused = { ...running, ...pauseTimer(running, NOW + 5 * MINUTE) }
		expect(paused).toMatchObject({ endsAt: 0, pausedLeft: 15 * MINUTE })
		expect(timerView(paused, NOW + 50 * MINUTE)).toEqual({ state: 'paused', left: 15 * MINUTE })
		const resumed = { ...paused, ...startTimer(paused, NOW + 50 * MINUTE) }
		expect(timerView(resumed, NOW + 60 * MINUTE)).toEqual({ state: 'running', left: 5 * MINUTE })
		expect(pauseTimer(paused, NOW)).toEqual({})
	})

	it('reinicia y cambia de duración', () => {
		expect(resetTimer()).toEqual({ endsAt: 0, pausedLeft: 0 })
		expect(resetTimer(40)).toEqual({ duration: 40 * MINUTE, endsAt: 0, pausedLeft: 0 })
		expect(resetTimer(1.5)).toEqual({ duration: 90_000, endsAt: 0, pausedLeft: 0 })
		for (const minutes of [0, -5, 1000, Number.NaN]) expect(resetTimer(minutes)).toBeNull()
	})

	it('no muestra más que la duración si el reloj va atrasado', () => {
		const running = { ...ready, ...startTimer(ready, NOW) }
		expect(timerView(running, NOW - 90_000)).toEqual({ state: 'running', left: 20 * MINUTE })
	})

	it('escribe minutos y segundos, y solo llega a 00:00 al terminar', () => {
		expect(timerText(20 * MINUTE)).toBe('20:00')
		expect(timerText(20 * MINUTE - 1)).toBe('20:00')
		expect(timerText(19 * MINUTE + 59_000)).toBe('19:59')
		expect(timerText(1)).toBe('00:01')
		expect(timerText(0)).toBe('00:00')
		expect(timerText(120 * MINUTE)).toBe('120:00')
	})

	it('rechaza duraciones fuera de rango', () => {
		expect(() => temporizadorShapeProps.duration.validate(0)).toThrow()
		expect(() => temporizadorShapeProps.duration.validate(1000 * MINUTE)).toThrow()
		expect(() => temporizadorShapeProps.endsAt.validate(-1)).toThrow()
		expect(temporizadorShapeProps.duration.validate(40 * MINUTE)).toBe(40 * MINUTE)
	})
})
