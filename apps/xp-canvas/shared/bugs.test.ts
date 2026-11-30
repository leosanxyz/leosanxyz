import { describe, expect, it } from 'vitest'
import { CODEX_LINE, codexText, emptyDraft, evidenceProblem, hasContent, reportProblems, type BugDraft, type BugFile } from './bugs'

const image: BugFile = { id: 'a', kind: 'image', name: 'captura.png', size: 1000 }
const complete: BugDraft = {
	title: 'La palanca no baja el puente', actual: 'Jalo la palanca y el puente se queda arriba.', expected: 'El puente debería bajar.',
	steps: ['Abre el juego', 'Jala la palanca dos veces'], unless: 'Si la jalo una sola vez, sí baja.', times: 5, evidence: [image],
}
const messages = (draft: BugDraft) => reportProblems(draft).map((problem) => problem.message)

describe('what a bug report needs before it can be saved', () => {
	it('lists everything an empty form is missing, in the order of the form', () => {
		expect(messages(emptyDraft())).toEqual(['Ponle un título a tu reporte.', 'Cuenta qué pasa.', 'Di qué debería pasar.', 'Escribe al menos dos pasos desde que abres el juego.', 'Cuenta cuándo no pasa.', 'Di cuántas veces seguidas lo hiciste pasar.', 'Sube al menos una captura.'])
	})
	it('accepts a complete report', () => {
		expect(reportProblems(complete)).toEqual([])
	})
	it('asks for two written steps and points at the empty one', () => {
		expect(reportProblems({ ...complete, steps: ['Abre el juego', '  '] })).toEqual([{ field: 'steps', step: 1, message: 'Escribe al menos dos pasos desde que abres el juego.' }])
		expect(reportProblems({ ...complete, steps: ['Abre el juego', '', 'Jala la palanca'] })).toEqual([{ field: 'steps', step: 1, message: 'El paso 2 está vacío. Escríbelo o quítalo.' }])
	})
	it('does not take a word or two for an answer', () => {
		expect(messages({ ...complete, title: 'Bug', actual: 'No sirve', expected: 'Que sí', unless: 'Nunca' })).toEqual(['El título está muy corto. Di cuál es el bug en una línea.', 'Cuenta qué pasa con más detalle.', 'Di con más detalle qué debería pasar.', 'Cuenta con más detalle cuándo no pasa.'])
	})
	it('wants a whole number of times, at least one', () => {
		for (const times of ['', 0, 2.5, 1000] as const) expect(messages({ ...complete, times: times as number })).toEqual(['Di cuántas veces seguidas lo hiciste pasar.'])
		expect(reportProblems({ ...complete, times: 1 })).toEqual([])
	})
	it('needs a capture even when there is a video', () => {
		expect(messages({ ...complete, evidence: [{ ...image, kind: 'video' }] })).toEqual(['Sube al menos una captura.'])
	})
})

describe('the report as text for Codex', () => {
	it('starts with the line that keeps Codex on this bug and lists the steps in order', () => {
		expect(codexText(complete)).toBe(`${CODEX_LINE}

Bug: La palanca no baja el puente

Qué pasa:
Jalo la palanca y el puente se queda arriba.

Qué debería pasar:
El puente debería bajar.

Pasos desde que abres el juego:
1. Abre el juego
2. Jala la palanca dos veces

Cuándo NO pasa:
Si la jalo una sola vez, sí baja.

Lo hice pasar 5 veces seguidas.`)
	})
	it('leaves out what is still empty', () => {
		expect(codexText({ ...emptyDraft(), title: 'Se cae del mapa', times: 1 })).toBe(`${CODEX_LINE}\n\nBug: Se cae del mapa\n\nLo hice pasar 1 vez.`)
	})
	it('knows when a form has anything written', () => {
		expect(hasContent(emptyDraft())).toBe(false)
		expect(hasContent({ ...emptyDraft(), steps: ['', 'Abre el juego'] })).toBe(true)
	})
})

describe('what can be uploaded as evidence', () => {
	const megabyte = 1024 * 1024
	it('takes captures up to 10 MB and two videos up to 50 MB', () => {
		expect(evidenceProblem({ type: 'image/png', size: 10 * megabyte }, [])).toBeNull()
		expect(evidenceProblem({ type: 'image/png', size: 10 * megabyte + 1 }, [])).toBe('Esa captura pesa 10 MB. El límite es 10 MB.')
		expect(evidenceProblem({ type: 'video/mp4', size: 50 * megabyte }, [image, { ...image, kind: 'video' }])).toBeNull()
		expect(evidenceProblem({ type: 'video/mp4', size: 80 * megabyte }, [])).toBe('Ese video pesa 80 MB. El límite es 50 MB: graba menos tiempo o sube capturas.')
		expect(evidenceProblem({ type: 'video/webm', size: megabyte }, [{ ...image, kind: 'video' }, { ...image, kind: 'video' }])).toBe('Ya tienes 2 videos. Quita uno para subir otro.')
	})
	it('stops at six captures and refuses other files', () => {
		expect(evidenceProblem({ type: 'image/jpeg', size: megabyte }, Array(6).fill(image))).toBe('Ya tienes 6 capturas. Quita una para subir otra.')
		expect(evidenceProblem({ type: 'application/pdf', size: megabyte }, [])).toBe('Ese archivo no sirve aquí. Sube capturas PNG o JPG, o un video MP4 o WebM.')
	})
})
