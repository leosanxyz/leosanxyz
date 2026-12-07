import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
	LINE_MAX, ROUNDS_MAX, ROUNDS_START, TEXT_MAX, URL_MAX,
	emptyPaEntrega, emptyRound, emptyRpEntrega, entregaProblems, prSummaryText, reviewerPromptText,
	type ExamEntrega, type ExamProblem, type ExamRecord, type ExamRound, type ExamTrack,
	type PaEntrega, type PaFicha, type RpEntrega,
} from '../../shared/examen'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'
import { usePortal } from '../portal/PortalProvider'
import { MediaUploader } from './ExamMedia'

const problemId = (problem: Pick<ExamProblem, 'field' | 'index'>) =>
	problem.index !== undefined ? `exam-${problem.field}-${problem.index}` : `exam-${problem.field}`

function loadStoredEntrega(key: string, track: ExamTrack): ExamEntrega | null {
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
		if (!raw || typeof raw !== 'object') return null
		if (track === 'rp') {
			const saved = raw as Partial<RpEntrega>
			if (!Array.isArray(saved.firstPrompt) || !Array.isArray(saved.after) || !Array.isArray(saved.rounds)) return null
			const rounds: ExamRound[] = saved.rounds.slice(0, ROUNDS_MAX).map((r) => ({
				asked: typeof r?.asked === 'string' ? r.asked : '',
				saw: typeof r?.saw === 'string' ? r.saw : '',
				adjusted: typeof r?.adjusted === 'string' ? r.adjusted : '',
			}))
			return { firstPrompt: saved.firstPrompt, rounds: rounds.length ? rounds : emptyRpEntrega().rounds, after: saved.after }
		}
		const saved = raw as Partial<PaEntrega>
		if (!Array.isArray(saved.firstPrompt) || !Array.isArray(saved.after) || typeof saved.careLine !== 'string' || typeof saved.prUrl !== 'string') return null
		return { firstPrompt: saved.firstPrompt, careLine: saved.careLine, after: saved.after, prUrl: saved.prUrl }
	} catch { return null }
}

function fromInitial(track: ExamTrack, initial: ExamEntrega | null): ExamEntrega {
	if (!initial) return track === 'rp' ? emptyRpEntrega() : emptyPaEntrega()
	if (track === 'rp') {
		const rp = initial as RpEntrega
		const padded = rp.rounds.length >= ROUNDS_START ? rp.rounds : [...rp.rounds, ...Array.from({ length: ROUNDS_START - rp.rounds.length }, emptyRound)]
		return { firstPrompt: rp.firstPrompt, rounds: padded, after: rp.after }
	}
	const pa = initial as PaEntrega
	return { firstPrompt: pa.firstPrompt, careLine: pa.careLine, after: pa.after, prUrl: pa.prUrl }
}

export function EntregaForm({ track, initial, paFicha, onSaved, onCancel, preview = false, onPreviewBack }: {
	track: ExamTrack
	initial: ExamEntrega | null
	paFicha?: PaFicha
	onSaved?: (exam: ExamRecord) => void
	onCancel?: () => void
	preview?: boolean
	onPreviewBack?: () => void
}) {
	const { user } = usePortal()
	const storageKey = `xp-examen:entrega:${user?.id ?? 'anon'}:${track}`
	const [draft, setDraft] = useState<ExamEntrega>(() => (!preview && loadStoredEntrega(storageKey, track)) || fromInitial(track, initial))
	const [checked, setChecked] = useState(false)
	const [busy, setBusy] = useState(false)
	const [uploadingPrompt, setUploadingPrompt] = useState(false)
	const [uploadingAfter, setUploadingAfter] = useState(false)
	const [error, setError] = useState('')
	const [copyNotice, setCopyNotice] = useState('')
	const [previewSaved, setPreviewSaved] = useState(false)
	const actionsRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (preview) return
		try { localStorage.setItem(storageKey, JSON.stringify(draft)) } catch { /* Works without storage. */ }
	}, [draft, storageKey, preview])

	const forget = () => { try { localStorage.removeItem(storageKey) } catch { /* Nothing to clean. */ } }
	const set = (patch: Partial<RpEntrega> | Partial<PaEntrega>) => setDraft((prev) => ({ ...prev, ...patch }) as ExamEntrega)
	const problems = checked ? entregaProblems(track, draft) : []
	const problem = (field: string) => problems.find((item) => item.field === field)
	const focus = (target: Pick<ExamProblem, 'field' | 'index'>) => {
		const el = document.getElementById(problemId(target))
		el?.focus()
		el?.scrollIntoView({ block: 'center' })
	}

	async function copyText(text: string, message: string) {
		setError('')
		try {
			await navigator.clipboard.writeText(text)
			setCopyNotice(message)
		} catch {
			setError('No pude copiar al portapapeles. Inténtalo de nuevo.')
		}
	}

	async function submit(event: FormEvent) {
		event.preventDefault()
		if (preview) { setPreviewSaved(true); return }
		if (busy || !onSaved) return
		setChecked(true)
		setError('')
		const missing = entregaProblems(track, draft)
		if (missing.length) {
			requestAnimationFrame(() => actionsRef.current?.scrollIntoView({ block: 'end' }))
			return
		}
		if (uploadingPrompt || uploadingAfter) {
			setError('Espera a que terminen de subir tus archivos.')
			return
		}
		setBusy(true)
		try {
			const { exam } = await portalRequest<{ exam: ExamRecord }>('examen/entrega', 'PUT', { entrega: draft })
			forget()
			onSaved(exam)
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'No pude guardar tu entrega.')
			setBusy(false)
		}
	}

	const invalid = (field: string) => problem(field) ? { 'aria-invalid': true, 'aria-describedby': `exam-${field}-error` } : {}
	const complaint = (field: string) => problem(field) && <p className="xp-error" id={`exam-${field}-error`}>{problem(field)?.message}</p>

	const isRp = track === 'rp'
	const rp = draft as RpEntrega
	const pa = draft as PaEntrega

	const updateRound = (index: number, key: keyof ExamRound, value: string) => {
		set({ rounds: rp.rounds.map((round, at) => at === index ? { ...round, [key]: value } : round) })
	}

	return <form className="xp-form exam-form" noValidate onSubmit={submit}
		onKeyDown={(event) => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}>
		<MediaUploader
			id="exam-firstPrompt"
			slot="firstPrompt"
			label={isRp ? 'Captura de tu primer mensaje a Codex' : 'Captura de tu primer mensaje a tu agente'}
			files={draft.firstPrompt}
			onChange={(firstPrompt) => set({ firstPrompt })}
			onBusyChange={setUploadingPrompt}
			invalid={Boolean(problem('firstPrompt'))}
			errorId="exam-firstPrompt-error"
			errorMessage={problem('firstPrompt')?.message}
		/>

		{isRp ? <>
			<fieldset>
				<legend>Tu bitácora de rondas<small>Mínimo 1 ronda</small></legend>
				<ol className="exam-rounds">
					{rp.rounds.map((round, index) => <li key={index} className="exam-round" data-invalid={problem('rounds')?.index === index || undefined}>
						<div className="exam-round__head">
							<b>Ronda {index + 1}</b>
							{rp.rounds.length > 1 && <button type="button" className="xp-icon-button" aria-label={`Quitar ronda ${index + 1}`} title="Quitar ronda"
								onClick={() => set({ rounds: rp.rounds.filter((_, at) => at !== index) })}><Icon name="close" size={16} /></button>}
						</div>
						<div className="exam-round__fields">
							<label><span>Pedí</span>
								<input id={`exam-rounds-${index}`} value={round.asked} maxLength={LINE_MAX} autoComplete="off"
									placeholder="Qué le pediste a Codex"
									onChange={(event) => updateRound(index, 'asked', event.target.value)}
									aria-invalid={problem('rounds')?.index === index && !round.asked.trim() || undefined} />
							</label>
							<label><span>Jugué y vi</span>
								<input value={round.saw} maxLength={LINE_MAX} autoComplete="off"
									placeholder="Qué notaste al probar el cambio"
									onChange={(event) => updateRound(index, 'saw', event.target.value)}
									aria-invalid={problem('rounds')?.index === index && !round.saw.trim() || undefined} />
							</label>
							<label><span>Ajusté o quité</span>
								<input value={round.adjusted} maxLength={LINE_MAX} autoComplete="off"
									placeholder="Qué cambiaste o quitaste después"
									onChange={(event) => updateRound(index, 'adjusted', event.target.value)}
									aria-invalid={problem('rounds')?.index === index && !round.adjusted.trim() || undefined} />
							</label>
						</div>
					</li>)}
				</ol>
				{complaint('rounds')}
				{rp.rounds.length < ROUNDS_MAX && <button type="button" className="portal-button exam-add" onClick={() => {
					const nextIndex = rp.rounds.length
					set({ rounds: [...rp.rounds, emptyRound()] })
					requestAnimationFrame(() => document.getElementById(`exam-rounds-${nextIndex}`)?.focus())
				}}><Icon name="plus" size={18} />Agregar ronda</button>}
			</fieldset>
		</> : <>
			<label>Qué mejoraste o quitaste en tu pasada de cuidado
				<textarea id="exam-careLine" value={pa.careLine} maxLength={TEXT_MAX}
					placeholder="Una cosa que dejaste mejor al probar en Unity, o algo que quitaste porque sobraba"
					onChange={(event) => set({ careLine: event.target.value })} {...invalid('careLine')} />
				{complaint('careLine')}
			</label>
		</>}

		<MediaUploader
			id="exam-after"
			slot="after"
			label={isRp ? 'Tu después (captura o clip con la mejora)' : 'Tu después (captura o clip funcionando)'}
			files={draft.after}
			onChange={(after) => set({ after })}
			onBusyChange={setUploadingAfter}
			invalid={Boolean(problem('after'))}
			errorId="exam-after-error"
			errorMessage={problem('after')?.message}
		/>

		{!isRp && <>
			<label>Enlace a tu PR abierto en GitHub
				<input id="exam-prUrl" type="url" value={pa.prUrl} maxLength={URL_MAX} autoComplete="off"
					placeholder="https://github.com/usuario/repo/pull/12"
					onChange={(event) => set({ prUrl: event.target.value })} {...invalid('prUrl')} />
				{complaint('prUrl')}
			</label>
			<div className="exam-helper-bar">
				<button type="button" className="portal-button" onClick={() => void copyText(reviewerPromptText(pa.prUrl, paFicha?.ticket), 'Prompt del revisor copiado.')}>
					Copiar prompt del revisor
				</button>
				<button type="button" className="portal-button" onClick={() => void copyText(prSummaryText(paFicha ?? { ticket: '', ideas: ['', '', ''], choiceReason: '', signals: ['', ''], outOfScope: '', before: [] }, pa.careLine), 'Resumen para tu PR copiado.')}>
					Copiar resumen para tu PR
				</button>
				{copyNotice && <p className="exam-copy-note" role="status">{copyNotice}</p>}
			</div>
		</>}

		{isRp && <p className="exam-footnote">Recuerda subir tu juego empaquetado (<code>.rbxl</code> o <code>.zip</code> sin caché) a Schoology.</p>}

		{problems.length > 0 && <div className="exam-missing" role="alert">
			<strong>Todavía no se puede guardar. Te falta:</strong>
			<ul>{problems.map((item) => <li key={problemId(item)}><button type="button" onClick={() => focus(item)}>{item.message}</button></li>)}</ul>
		</div>}
		{error && <p className="xp-error" role="alert">{error}</p>}

		{previewSaved && <p className="exam-copy-note" role="status">Solo vista previa (sin guardar).</p>}
		<div className="exam-actions" ref={actionsRef}>
			{preview && onPreviewBack && <button type="button" className="portal-button" onClick={onPreviewBack}>Volver al Paso 1</button>}
			{!preview && onCancel && <button type="button" className="portal-button" disabled={busy} onClick={() => { forget(); onCancel() }}>Cancelar</button>}
			<button className="xp-primary" disabled={busy}>{busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Guardar entrega'}</button>
		</div>
	</form>
}
