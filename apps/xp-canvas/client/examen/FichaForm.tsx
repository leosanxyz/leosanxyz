import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
	LINE_MAX, OBSERVATION_MAX, OBSERVATIONS_COUNT, TEXT_MAX,
	emptyPaFicha, emptyRpFicha, fichaProblems,
	type ExamFicha, type ExamProblem, type ExamRecord, type ExamTrack, type PaFicha, type RpFicha,
} from '../../shared/examen'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'
import { usePortal } from '../portal/PortalProvider'
import { MediaUploader } from './ExamMedia'

const IDEA_LETTERS = ['A', 'B', 'C'] as const

const problemId = (problem: Pick<ExamProblem, 'field' | 'index'>) =>
	problem.index !== undefined ? `exam-${problem.field}-${problem.index}` : `exam-${problem.field}`

function loadStoredFicha(key: string, track: ExamTrack): ExamFicha | null {
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
		if (!raw || typeof raw !== 'object') return null
		if (track === 'rp') {
			const base = emptyRpFicha(), saved = raw as Partial<RpFicha>
			const observations = Array.isArray(saved.observations)
				? Array.from({ length: OBSERVATIONS_COUNT }, (_, i) => typeof saved.observations?.[i] === 'string' ? saved.observations[i] : '')
				: base.observations
			const ideas: [string, string, string] = [0, 1, 2].map((i) => typeof saved.ideas?.[i] === 'string' ? saved.ideas[i] : '') as [string, string, string]
			const signals: [string, string] = [0, 1].map((i) => typeof saved.signals?.[i] === 'string' ? saved.signals[i] : '') as [string, string]
			if (typeof saved.moment !== 'string' || typeof saved.choiceReason !== 'string' || typeof saved.outOfScope !== 'string' || !Array.isArray(saved.before)) return null
			return { observations, moment: saved.moment, ideas, choiceReason: saved.choiceReason, signals, outOfScope: saved.outOfScope, before: saved.before }
		}
		const saved = raw as Partial<PaFicha>
		const ideas: [string, string, string] = [0, 1, 2].map((i) => typeof saved.ideas?.[i] === 'string' ? saved.ideas[i] : '') as [string, string, string]
		const signals: [string, string] = [0, 1].map((i) => typeof saved.signals?.[i] === 'string' ? saved.signals[i] : '') as [string, string]
		if (typeof saved.ticket !== 'string' || typeof saved.choiceReason !== 'string' || typeof saved.outOfScope !== 'string' || !Array.isArray(saved.before)) return null
		return { ticket: saved.ticket, ideas, choiceReason: saved.choiceReason, signals, outOfScope: saved.outOfScope, before: saved.before }
	} catch { return null }
}

export function FichaForm({ track, onSealed, preview = false }: { track: ExamTrack; onSealed?: (exam: ExamRecord) => void; preview?: boolean }) {
	const { user } = usePortal()
	const storageKey = `xp-examen:ficha:${user?.id ?? 'anon'}:${track}`
	const [draft, setDraft] = useState<ExamFicha>(() => (!preview && loadStoredFicha(storageKey, track)) || (track === 'rp' ? emptyRpFicha() : emptyPaFicha()))
	const [checked, setChecked] = useState(false)
	const [busy, setBusy] = useState(false)
	const [uploading, setUploading] = useState(false)
	const [error, setError] = useState('')
	const actionsRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (preview) return
		try { localStorage.setItem(storageKey, JSON.stringify(draft)) } catch { /* Works without storage. */ }
	}, [draft, storageKey, preview])

	const set = (patch: Partial<RpFicha> | Partial<PaFicha>) => setDraft((prev) => ({ ...prev, ...patch }) as ExamFicha)
	const problems = checked ? fichaProblems(track, draft) : []
	const problem = (field: string) => problems.find((item) => item.field === field)
	const focus = (target: Pick<ExamProblem, 'field' | 'index'>) => {
		const el = document.getElementById(problemId(target))
		el?.focus()
		el?.scrollIntoView({ block: 'center' })
	}

	async function submit(event: FormEvent) {
		event.preventDefault()
		if (busy || preview || !onSealed) return
		setChecked(true)
		setError('')
		const missing = fichaProblems(track, draft)
		if (missing.length) {
			requestAnimationFrame(() => actionsRef.current?.scrollIntoView({ block: 'end' }))
			return
		}
		if (uploading) {
			setError('Espera a que termine de subir tu archivo de Antes.')
			return
		}
		setBusy(true)
		try {
			const { exam } = await portalRequest<{ exam: ExamRecord }>('examen/ficha', 'PUT', { track, ficha: draft })
			try { localStorage.removeItem(storageKey) } catch { /* Nothing to clean. */ }
			onSealed(exam)
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'No pude sellar tu ficha.')
			setBusy(false)
		}
	}

	const invalid = (field: string) => problem(field) ? { 'aria-invalid': true, 'aria-describedby': `exam-${field}-error` } : {}
	const complaint = (field: string) => problem(field) && <p className="xp-error" id={`exam-${field}-error`}>{problem(field)?.message}</p>

	const isRp = track === 'rp'
	const rp = draft as RpFicha
	const pa = draft as PaFicha

	return <form className="xp-form exam-form" noValidate onSubmit={submit}
		onKeyDown={(event) => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}>
		{isRp ? <>
			<fieldset>
				<legend>5 cosas que noto jugando<small>Anota al menos 3 antes de sellar: momento + qué siente el jugador.</small></legend>
				<ol className="exam-numbered">
					{rp.observations.map((value, index) => <li key={index}>
						<b>{index + 1}</b>
						<input id={`exam-observations-${index}`} value={value} maxLength={OBSERVATION_MAX} autoComplete="off"
							placeholder="momento + qué siente el jugador"
							aria-label={`Observación ${index + 1}`}
							onChange={(event) => set({ observations: rp.observations.map((item, at) => at === index ? event.target.value : item) })}
							aria-invalid={problem('observations')?.index === index || undefined}
							aria-describedby={problem('observations') ? 'exam-observations-error' : undefined} />
					</li>)}
				</ol>
				{complaint('observations')}
			</fieldset>
			<label>El momento que voy a mejorar<small>Algo que ya existe en tu juego, sin mecánica nueva.</small>
				<input id="exam-moment" value={rp.moment} maxLength={LINE_MAX} autoComplete="off"
					onChange={(event) => set({ moment: event.target.value })} {...invalid('moment')} />
				{complaint('moment')}
			</label>
		</> : <>
			<label>Tu ticket de Linear
				<input id="exam-ticket" value={pa.ticket} maxLength={LINE_MAX} autoComplete="off"
					placeholder="ej. XP-42 · Título del ticket"
					onChange={(event) => set({ ticket: event.target.value })} {...invalid('ticket')} />
				{complaint('ticket')}
			</label>
		</>}

		<fieldset>
			<legend>{isRp ? '3 ideas distintas' : '3 formas distintas de resolver «Tu decisión»'}<small>Las 3 son obligatorias.</small></legend>
			<ol className="exam-numbered">
				{draft.ideas.map((value, index) => <li key={IDEA_LETTERS[index]}>
					<b>{IDEA_LETTERS[index]}</b>
					<input id={`exam-ideas-${index}`} value={value} maxLength={LINE_MAX} autoComplete="off"
						placeholder={isRp ? `Idea ${IDEA_LETTERS[index]}` : `Opción ${IDEA_LETTERS[index]}`}
						aria-label={isRp ? `Idea ${IDEA_LETTERS[index]}` : `Opción ${IDEA_LETTERS[index]}`}
						onChange={(event) => set({ ideas: draft.ideas.map((item, at) => at === index ? event.target.value : item) as [string, string, string] })}
						aria-invalid={problem('ideas')?.index === index || undefined}
						aria-describedby={problem('ideas') ? 'exam-ideas-error' : undefined} />
				</li>)}
			</ol>
			{complaint('ideas')}
		</fieldset>

		<label>Cuál elijo y por qué<small>{isRp ? 'Pensando en quien juega.' : 'Desde la experiencia del jugador.'}</small>
			<textarea id="exam-choiceReason" value={draft.choiceReason} maxLength={TEXT_MAX}
				onChange={(event) => set({ choiceReason: event.target.value })} {...invalid('choiceReason')} />
			{complaint('choiceReason')}
		</label>

		<fieldset>
			<legend>{isRp ? 'En qué se va a notar' : '2 señales concretas de que quedó bien hecho'}<small>{isRp ? 'Dos señales concretas que alguien pueda ver al jugar.' : 'Más allá de compilar.'}</small></legend>
			<ol className="exam-numbered">
				{draft.signals.map((value, index) => <li key={index}>
					<b>{index + 1}</b>
					<input id={`exam-signals-${index}`} value={value} maxLength={LINE_MAX} autoComplete="off"
						placeholder={`Señal ${index + 1}`}
						aria-label={`Señal ${index + 1}`}
						onChange={(event) => set({ signals: draft.signals.map((item, at) => at === index ? event.target.value : item) as [string, string] })}
						aria-invalid={problem('signals')?.index === index || undefined}
						aria-describedby={problem('signals') ? 'exam-signals-error' : undefined} />
				</li>)}
			</ol>
			{complaint('signals')}
		</fieldset>

		<label>{isRp ? 'Qué NO voy a tocar' : 'Qué queda fuera de alcance'}
			<input id="exam-outOfScope" value={draft.outOfScope} maxLength={LINE_MAX} autoComplete="off"
				onChange={(event) => set({ outOfScope: event.target.value })} {...invalid('outOfScope')} />
			{complaint('outOfScope')}
		</label>

		<MediaUploader
			id="exam-before"
			slot="before"
			label="Tu antes"
			hint={isRp ? 'Sube 1 o 2 capturas o un clip corto del juego antes de cambiar nada.' : 'Sube 1 o 2 capturas o un clip corto en Unity antes de cambiar nada.'}
			files={draft.before}
			onChange={(before) => set({ before })}
			onBusyChange={setUploading}
			invalid={Boolean(problem('before'))}
			errorId="exam-before-error"
			errorMessage={problem('before')?.message}
		/>

		{problems.length > 0 && <div className="exam-missing" role="alert">
			<strong>Todavía no se puede sellar. Te falta:</strong>
			<ul>{problems.map((item) => <li key={problemId(item)}><button type="button" onClick={() => focus(item)}>{item.message}</button></li>)}</ul>
		</div>}
		{error && <p className="xp-error" role="alert">{error}</p>}

		{!preview && <div className="exam-actions" ref={actionsRef}>
			<p className="exam-seal-note"><Icon name="lock" size={16} /> Al sellar se guarda la hora y el Paso 1 queda cerrado para abrir el Paso 2.</p>
			<button className="xp-primary" disabled={busy}>{busy ? 'Sellando…' : 'Sellar ficha y abrir Paso 2'}</button>
		</div>}
	</form>
}
