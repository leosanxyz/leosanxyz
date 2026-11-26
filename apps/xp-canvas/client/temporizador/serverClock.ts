// La cuenta se calcula contra la hora del servidor: un reloj mal puesto en una laptop no mueve el temporizador.
let offset = 0
let measured: Promise<void> | null = null

/** La hora del servidor, en ms. Antes de medir, y si la medición falla, es la del dispositivo. */
export const serverNow = () => Date.now() + offset

/** Mide el desfase una vez por pestaña. De tres intentos se queda con el de ida y vuelta más corta. */
export function syncServerClock() {
	measured ??= (async () => {
		let best = Infinity
		for (let i = 0; i < 3; i++) {
			const sent = performance.now(), sentAt = Date.now()
			const data = await (await fetch('/api/health', { cache: 'no-store' })).json() as { now?: unknown }
			const trip = performance.now() - sent
			if (typeof data.now === 'number' && trip < best) { best = trip; offset = data.now - (sentAt + trip / 2) }
		}
	})().catch(() => { measured = null })
	return measured
}
