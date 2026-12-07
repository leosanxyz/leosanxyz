import { describe, expect, it } from 'vitest'
import {
	agentSummaryText, detectExamTrack, emptyPaEntrega, emptyPaFicha, emptyRpEntrega, emptyRpFicha,
	entregaProblems, examFileProblem, fichaProblems, parseGithubPrUrl, prSummaryText, reviewerPromptText,
	type ExamFile, type PaEntrega, type PaFicha, type RpEntrega, type RpFicha,
} from './examen'

const img: ExamFile = { id: 'img-1', kind: 'image', name: 'captura.png', size: 1200 }
const vid: ExamFile = { id: 'vid-1', kind: 'video', name: 'clip.mp4', size: 8000 }

const rpFichaOk: RpFicha = {
	observations: ['El salto se siente pesado', 'La moneda casi no se ve', 'Al tocar lava no hay pausa', '', ''],
	moment: 'El salto entre plataformas del nivel 1',
	ideas: ['Agregar coyote time', 'Dar más sonido y partículas al aterrizar', 'Cambiar la gravedad al caer'],
	choiceReason: 'Elijo coyote time porque el jugador siente que el control responde mejor sin cambiar el mapa.',
	signals: ['El jugador alcanza el borde 9 de 10 veces', 'Se ve una pequeña nube al despegar'],
	outOfScope: 'No voy a agregar enemigos ni niveles nuevos',
	before: [img],
}

const paFichaOk: PaFicha = {
	ticket: 'XP-42 · Mejorar respuesta del inventario al equipar',
	ideas: ['Sonido y brillo rápido en la ranura', 'Animación de escala al equipar', 'Tooltip de confirmación'],
	choiceReason: 'Elijo sonido corto con destello en la ranura para confirmar sin tapar la pantalla.',
	signals: ['Al hacer clic se distingue el ítem activo al instante', 'No hay retraso ni parpadeo al cambiar rápido'],
	outOfScope: 'No cambiaré el sistema de guardado ni el layout del menú',
	before: [vid],
}

const rpEntregaOk: RpEntrega = {
	firstPrompt: [img],
	rounds: [
		{ asked: 'Agrega 120 ms de coyote time al salto', saw: 'Ya no fallo el borde, pero a veces salto dos veces', adjusted: 'Bloqueé el coyote time al primer salto' },
		{ asked: '', saw: '', adjusted: '' },
		{ asked: '', saw: '', adjusted: '' },
	],
	after: [vid],
}

const paEntregaOk: PaEntrega = {
	firstPrompt: [img],
	careLine: 'Quité un log de depuración que ensuciaba la consola y cuidé que el foco del teclado siguiera visible.',
	after: [img],
	prUrl: 'https://github.com/leosanxyz/juego-demo/pull/42',
}

describe('automatic track detection from group name', () => {
	it('recognizes RP group names with or without accents', () => {
		expect(detectExamTrack('1.º · Resolución de problemas')).toBe('rp')
		expect(detectExamTrack('Resolucion de problemas A')).toBe('rp')
		expect(detectExamTrack('RP 2026')).toBe('rp')
		expect(detectExamTrack('Primero B')).toBe('rp')
	})
	it('recognizes PA and TE group names', () => {
		expect(detectExamTrack('Pipelines de animación')).toBe('pa')
		expect(detectExamTrack('5.º · PA')).toBe('pa')
		expect(detectExamTrack('7.º · Tecnología educativa')).toBe('pa')
		expect(detectExamTrack('5.º y 7.º · PA y TE')).toBe('pa')
		expect(detectExamTrack('Quinto semestre')).toBe('pa')
		expect(detectExamTrack('Séptimo A')).toBe('pa')
	})
	it('returns null for unassigned or generic groups without false positives on substrings', () => {
		expect(detectExamTrack(null)).toBeNull()
		expect(detectExamTrack('')).toBeNull()
		expect(detectExamTrack('QA0001')).toBeNull()
		expect(detectExamTrack('Grupo de arte')).toBeNull()
		expect(detectExamTrack('Carpeta parte 1')).toBeNull()
		expect(detectExamTrack('Grupo QA')).toBeNull()
	})
})

describe('Step 1 validation (ficha previa)', () => {
	it('lists every missing field in form order for RP', () => {
		expect(fichaProblems('rp', emptyRpFicha()).map((p) => p.field)).toEqual([
			'observations', 'moment', 'ideas', 'choiceReason', 'signals', 'outOfScope', 'before',
		])
	})
	it('requires at least 3 filled observations for RP and accepts 3..5', () => {
		expect(fichaProblems('rp', rpFichaOk)).toEqual([])
		const twoOnly = { ...rpFichaOk, observations: ['Uno', 'Dos', '', '', ''] }
		expect(fichaProblems('rp', twoOnly)).toEqual([{ field: 'observations', index: 2, message: 'Anota al menos 3 cosas que notas jugando.' }])
	})
	it('points at the exact missing idea or signal', () => {
		expect(fichaProblems('rp', { ...rpFichaOk, ideas: ['A', '  ', 'C'] })).toEqual([
			{ field: 'ideas', index: 1, message: 'Escribe las 3 ideas distintas (falta la Idea B).' },
		])
		expect(fichaProblems('pa', { ...paFichaOk, signals: ['Señal 1', ''] })).toEqual([
			{ field: 'signals', index: 1, message: 'Escribe las 2 señales concretas (falta la Señal 2).' },
		])
	})
	it('validates PA Step 1 and accepts a clip as Antes', () => {
		expect(fichaProblems('pa', paFichaOk)).toEqual([])
		expect(fichaProblems('pa', emptyPaFicha()).map((p) => p.field)).toEqual([
			'ticket', 'ideas', 'choiceReason', 'signals', 'outOfScope', 'before',
		])
	})
})

describe('Step 2 validation (entrega)', () => {
	it('validates RP Step 2: first prompt image, at least one complete round, no half-filled rounds, and After', () => {
		expect(entregaProblems('rp', rpEntregaOk)).toEqual([])
		expect(entregaProblems('rp', emptyRpEntrega()).map((p) => p.field)).toEqual(['firstPrompt', 'rounds', 'after'])
		const half = { ...rpEntregaOk, rounds: [rpEntregaOk.rounds[0], { asked: 'Cambia el color', saw: '', adjusted: '' }] }
		expect(entregaProblems('rp', half)).toEqual([{ field: 'rounds', index: 1, message: 'La ronda 2 está a medias. Completa sus tres campos o déjala vacía.' }])
		expect(entregaProblems('rp', { ...rpEntregaOk, firstPrompt: [vid] })).toEqual([{ field: 'firstPrompt', message: 'Tu primer mensaje solo acepta capturas de imagen.' }])
	})
	it('validates PA Step 2 including GitHub PR URLs', () => {
		expect(entregaProblems('pa', paEntregaOk)).toEqual([])
		expect(entregaProblems('pa', emptyPaEntrega()).map((p) => p.field)).toEqual(['firstPrompt', 'careLine', 'after', 'prUrl'])
		for (const bad of ['https://github.com/org/repo', 'http://github.com/org/repo/pull/1', 'https://example.com/pull/2', 'PR 42']) {
			expect(parseGithubPrUrl(bad)).toBeNull()
			expect(entregaProblems('pa', { ...paEntregaOk, prUrl: bad }).map((p) => p.field)).toEqual(['prUrl'])
		}
		expect(parseGithubPrUrl('https://github.com/org/repo-1/pull/128/files')).toEqual({ url: 'https://github.com/org/repo-1/pull/128/files', number: '128' })
	})
})

describe('file upload rules per slot', () => {
	const mb = 1024 * 1024
	it('allows images and mp4/webm/mov videos for before/after up to 2 files per slot', () => {
		expect(examFileProblem({ type: 'image/png', size: 10 * mb }, 'before', [])).toBeNull()
		expect(examFileProblem({ type: 'image/png', size: 10 * mb + 1 }, 'before', [])).toMatch(/10 MB/)
		expect(examFileProblem({ type: 'video/mp4', size: 50 * mb }, 'after', [img])).toBeNull()
		expect(examFileProblem({ type: 'video/quicktime', size: 12 * mb }, 'before', [])).toBeNull()
		expect(examFileProblem({ type: 'video/webm', size: 50 * mb + 1 }, 'after', [])).toMatch(/50 MB/)
		expect(examFileProblem({ type: 'image/webp', size: mb }, 'after', [img, vid])).toMatch(/hasta 2 archivos/)
	})
	it('allows only images for firstPrompt and rejects unsupported types', () => {
		expect(examFileProblem({ type: 'video/mp4', size: mb }, 'firstPrompt', [])).toMatch(/solo capturas de imagen/)
		expect(examFileProblem({ type: 'image/gif', size: mb }, 'firstPrompt', [img])).toBeNull()
		expect(examFileProblem({ type: 'application/pdf', size: mb }, 'before', [])).toMatch(/no sirve/)
	})
})

describe('one-click copy helpers', () => {
	it('formats clean agent summaries for RP and PA', () => {
		const rpText = agentSummaryText('rp', rpFichaOk)
		expect(rpText).toContain('Momento a mejorar:\nEl salto entre plataformas del nivel 1')
		expect(rpText).toContain('Decisión:\nElijo coyote time')
		expect(rpText).toContain('- El jugador alcanza el borde 9 de 10 veces')
		expect(rpText).toContain('Qué NO tocar:\nNo voy a agregar enemigos ni niveles nuevos')

		const paText = agentSummaryText('pa', paFichaOk)
		expect(paText).toContain('Ticket: XP-42 · Mejorar respuesta del inventario al equipar')
		expect(paText).toContain('Fuera de alcance (NO tocar):')
	})
	it('builds the reviewer prompt with the parsed PR number or placeholder', () => {
		expect(reviewerPromptText('https://github.com/org/repo/pull/77', 'XP-42 · Inv')).toBe(
			'Revisa el PR #77 contra este ticket. Dime qué pide el ticket que el PR no cumple y qué cambió que el ticket no pedía.\n\nTicket: XP-42 · Inv',
		)
		expect(reviewerPromptText('')).toBe(
			'Revisa el PR #[número] contra este ticket. Dime qué pide el ticket que el PR no cumple y qué cambió que el ticket no pedía.',
		)
	})
	it('builds the PR summary with decision, signals and Cuidado line', () => {
		const summary = prSummaryText(paFichaOk, paEntregaOk.careLine)
		expect(summary).toContain('Ticket: XP-42')
		expect(summary).toContain('## Decisión\nElijo sonido corto')
		expect(summary).toContain('## Cuidado\nQuité un log de depuración')
	})
})
