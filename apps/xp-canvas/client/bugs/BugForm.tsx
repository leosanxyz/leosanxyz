import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
	BUG_IMAGE_BYTES, BUG_IMAGE_TYPES, BUG_VIDEO_BYTES, BUG_VIDEO_TYPES, IMAGES_MAX, OWN_CASE, STEP_MAX, STEPS_MAX, TEXT_MAX, TIMES_MAX, TITLE_MAX, VIDEOS_MAX,
	emptyDraft, evidenceProblem, reportProblems, type BugDraft, type BugField, type BugFile, type BugProblem, type BugReport,
} from '../../shared/bugs'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'
import { usePortal } from '../portal/PortalProvider'
import { fileUrl, ReportActions } from './BugReport'

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))
const fieldId = (problem: Pick<BugProblem, 'field' | 'step'>) => problem.field === 'steps' ? `bug-step-${problem.step ?? 0}` : `bug-${problem.field}`

/** A half-written report survives a reload or a closed tab. It lives in this browser only until it is saved. */
function storedDraft(key: string): BugDraft | null {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
		if (!saved || typeof saved !== 'object') return null
		const draft = { ...emptyDraft(), ...saved as Partial<BugDraft> }
		const texts = [draft.title, draft.actual, draft.expected, draft.unless]
		return texts.every((text) => typeof text === 'string') && (draft.times === '' || Number.isInteger(draft.times)) && Array.isArray(draft.steps) && draft.steps.every((step) => typeof step === 'string') && Array.isArray(draft.evidence) ? draft : null
	} catch { return null }
}

/** XHR instead of fetch: a video takes a while on the classroom network and only XHR reports how much has gone up. */
function uploadEvidence(file: File, onProgress: (fraction: number) => void) {
	return new Promise<BugFile>((resolve, reject) => {
		const request = new XMLHttpRequest()
		request.open('POST', '/api/portal/bugs/files')
		request.setRequestHeader('content-type', file.type)
		request.setRequestHeader('x-file-name', encodeURIComponent(file.name))
		request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total) }
		request.onerror = () => reject(new Error('No pude subir el archivo. Revisa tu conexión e inténtalo de nuevo.'))
		request.onload = () => {
			let data: BugFile & { error?: string }
			try { data = JSON.parse(request.responseText) } catch { data = { error: '' } as BugFile & { error?: string } }
			if (request.status === 201) resolve(data); else reject(new Error(data.error || 'No pude subir el archivo.'))
		}
		request.send(file)
	})
}

let uploadCount = 0

/** The report form. Without `onSent` it is Leo's preview: everything works but saving, so his example from class 18 stays as it was. */
export function BugForm({ initial, onSent, onCancel }: { initial: BugReport | null; onSent?: (report: BugReport) => void; onCancel?: () => void }) {
	const { user } = usePortal()
	const key = `xp-bug:${user?.id}:${OWN_CASE}`
	const [draft, setDraft] = useState<BugDraft>(() => storedDraft(key) ?? (initial ? { title: initial.title, actual: initial.actual, expected: initial.expected, steps: initial.steps, unless: initial.unless, times: initial.times, evidence: initial.evidence } : emptyDraft()))
	const [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
	const [uploads, setUploads] = useState<{ key: number; name: string; progress: number }[]>([]), [fileError, setFileError] = useState('')
	const picker = useRef<HTMLInputElement>(null), actions = useRef<HTMLDivElement>(null)
	// Uploads finish one after another; the ref is the list they add to, without waiting for a render.
	const evidence = useRef(draft.evidence)
	useEffect(() => { try { localStorage.setItem(key, JSON.stringify(draft)) } catch { /* Without storage the form still works. */ } }, [draft, key])
	const forget = () => { try { localStorage.removeItem(key) } catch { /* Nothing was stored. */ } }
	const set = (change: Partial<BugDraft>) => setDraft((previous) => ({ ...previous, ...change }))
	const setEvidence = (next: BugFile[]) => { evidence.current = next; set({ evidence: next }) }
	// After the first try the list of what is missing follows the form, so each fix makes its line go away.
	const problems = checked ? reportProblems(draft) : []
	const problem = (field: BugField) => problems.find((item) => item.field === field)
	const focus = (target: Pick<BugProblem, 'field' | 'step'>) => { const element = document.getElementById(fieldId(target)); element?.focus(); element?.scrollIntoView({ block: 'center' }) }

	async function addFiles(files: File[]) {
		setFileError('')
		for (const file of files) {
			const refusal = evidenceProblem(file, evidence.current)
			if (refusal) { setFileError(refusal); continue }
			const upload = ++uploadCount
			setUploads((all) => [...all, { key: upload, name: file.name, progress: 0 }])
			try {
				const saved = await uploadEvidence(file, (progress) => setUploads((all) => all.map((item) => item.key === upload ? { ...item, progress } : item)))
				// Read the list after the upload: a capture taken out meanwhile must stay out.
				setEvidence([...evidence.current, saved])
			}
			catch (cause) { setFileError(cause instanceof Error ? cause.message : 'No pude subir el archivo.') }
			finally { setUploads((all) => all.filter((item) => item.key !== upload)) }
		}
	}
	function stepKey(event: KeyboardEvent<HTMLInputElement>, index: number) {
		if (event.key === 'Enter' && draft.steps.length < STEPS_MAX) {
			set({ steps: [...draft.steps.slice(0, index + 1), '', ...draft.steps.slice(index + 1)] })
			requestAnimationFrame(() => document.getElementById(`bug-step-${index + 1}`)?.focus())
		} else if (event.key === 'Backspace' && !draft.steps[index] && draft.steps.length > 2) {
			event.preventDefault()
			set({ steps: draft.steps.filter((_, at) => at !== index) })
			requestAnimationFrame(() => document.getElementById(`bug-step-${Math.max(index - 1, 0)}`)?.focus())
		}
	}
	async function submit(event: FormEvent) {
		event.preventDefault(); if (busy || !onSent) return
		setChecked(true); setError('')
		const missing = reportProblems(draft)
		// The list of what is missing opens right above the button, where the student is looking; the page follows it down.
		if (missing.length) { requestAnimationFrame(() => actions.current?.scrollIntoView({ block: 'end' })); return }
		if (uploads.length) { setError(`Espera a que termine de subir ${uploads[0].name}.`); return }
		setBusy(true)
		try {
			const { report } = await portalRequest<{ report: BugReport }>('bugs/report', 'PUT', draft)
			forget(); onSent(report)
		} catch (cause) { setError(cause instanceof Error ? cause.message : 'No pude guardar tu reporte.'); setBusy(false) }
	}
	const invalid = (field: BugField) => problem(field) ? { 'aria-invalid': true, 'aria-describedby': `bug-${field}-error` } : {}
	const complaint = (field: BugField) => problem(field) && <p className="xp-error" id={`bug-${field}-error`}>{problem(field)?.message}</p>

	return <form className="xp-form bug-form" noValidate onSubmit={submit}
		// Enter in a one-line field would send a half-written report.
		onKeyDown={(event) => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}
		onPaste={(event) => { const files = [...event.clipboardData.files]; if (files.length) { event.preventDefault(); void addFiles(files) } }}>
		<label>Título del bug
			<input id="bug-title" value={draft.title} onChange={(event) => set({ title: event.target.value })} maxLength={TITLE_MAX} autoComplete="off" {...invalid('title')} />{complaint('title')}</label>
		<label>Qué pasa
			<textarea id="bug-actual" value={draft.actual} onChange={(event) => set({ actual: event.target.value })} maxLength={TEXT_MAX} {...invalid('actual')} />{complaint('actual')}</label>
		<label>Qué debería pasar
			<textarea id="bug-expected" value={draft.expected} onChange={(event) => set({ expected: event.target.value })} maxLength={TEXT_MAX} {...invalid('expected')} />{complaint('expected')}</label>
		<fieldset><legend>Pasos desde que abres el juego<small>En orden y uno por renglón. Alguien más debe poder seguirlos tal cual.</small></legend>
			<ol className="bug-form__steps">{draft.steps.map((step, index) => <li key={index}>
				<b>{index + 1}</b>
				<input id={`bug-step-${index}`} value={step} aria-label={`Paso ${index + 1}`} maxLength={STEP_MAX} autoComplete="off" onChange={(event) => set({ steps: draft.steps.map((value, at) => at === index ? event.target.value : value) })} onKeyDown={(event) => stepKey(event, index)}
					aria-invalid={problem('steps')?.step === index || undefined} aria-describedby={problem('steps') ? 'bug-steps-error' : undefined} />
				<button type="button" className="xp-icon-button" disabled={draft.steps.length <= 2} aria-label={`Quitar el paso ${index + 1}`} title="Quitar este paso" onClick={() => set({ steps: draft.steps.filter((_, at) => at !== index) })}><Icon name="close" size={18} /></button>
			</li>)}</ol>
			{complaint('steps')}
			{draft.steps.length < STEPS_MAX && <button type="button" className="portal-button bug-form__add" onClick={() => { set({ steps: [...draft.steps, ''] }); requestAnimationFrame(() => document.getElementById(`bug-step-${draft.steps.length}`)?.focus()) }}><Icon name="plus" size={18} />Agregar paso</button>}
		</fieldset>
		<label>Cuándo NO pasa<small>Algo parecido que sí funciona bien.</small>
			<textarea id="bug-unless" value={draft.unless} onChange={(event) => set({ unless: event.target.value })} maxLength={TEXT_MAX} {...invalid('unless')} />{complaint('unless')}</label>
		<label>Cuántas veces seguidas lo hiciste pasar
			<input id="bug-times" className="bug-form__times" type="number" inputMode="numeric" min={1} max={TIMES_MAX} value={draft.times} onChange={(event) => set({ times: event.target.value === '' ? '' : Math.trunc(Number(event.target.value)) })} {...invalid('times')} />{complaint('times')}</label>
		<fieldset><legend>Evidencia: antes y después<small>Capturas o un clip del bug pasando y, cuando lo arregles, ya arreglado. Puedes pegarlas aquí con Ctrl+V.</small></legend>
			<div className="bug-form__drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void addFiles([...event.dataTransfer.files]) }}>
				{draft.evidence.map((file, index) => <figure key={file.id} data-kind={file.kind}>
					{file.kind === 'image' ? <img src={fileUrl(file)} alt={`Captura ${index + 1}`} /> : <video src={fileUrl(file)} preload="metadata" muted />}
					<button type="button" className="xp-icon-button" aria-label={`Quitar ${file.kind === 'image' ? 'la captura' : 'el video'} ${file.name}`} title="Quitar" onClick={() => { setEvidence(evidence.current.filter((item) => item.id !== file.id)); void portalRequest(`bugs/files/${file.id}`, 'DELETE').catch(() => {}) }}><Icon name="close" size={16} /></button>
				</figure>)}
				{uploads.map((upload) => <figure key={upload.key} className="bug-form__uploading" role="status" aria-label={`Subiendo ${upload.name}`}><progress value={upload.progress} />{Math.round(upload.progress * 100)}%</figure>)}
				<button type="button" id="bug-evidence" className="bug-form__pick" onClick={() => picker.current?.click()} {...invalid('evidence')}><Icon name="plus" />Subir captura o video</button>
				<input ref={picker} type="file" hidden multiple accept={[...BUG_IMAGE_TYPES, ...BUG_VIDEO_TYPES].join(',')} onChange={(event) => { void addFiles([...event.target.files ?? []]); event.target.value = '' }} />
			</div>
			<p className="bug-form__limits">Capturas PNG o JPG de hasta {megabytes(BUG_IMAGE_BYTES)} MB, máximo {IMAGES_MAX}. Videos opcionales: hasta {VIDEOS_MAX}, MP4 o WebM, de hasta {megabytes(BUG_VIDEO_BYTES)} MB.</p>
			{fileError && <p className="xp-error" role="alert">{fileError}</p>}
			{complaint('evidence')}
		</fieldset>
		{problems.length > 0 && <div className="bug-form__missing" role="alert"><strong>Todavía no se puede guardar. Te falta:</strong>
			<ul>{problems.map((item) => <li key={fieldId(item)}><button type="button" onClick={() => focus(item)}>{item.message}</button></li>)}</ul>
		</div>}
		{error && <p className="xp-error" role="alert">{error}</p>}
		<div className="bug-form__actions" ref={actions}>
			<ReportActions draft={draft} author={{ name: user?.name ?? '', username: user?.role === 'student' ? user.username : undefined }} />
			{onCancel && <button type="button" className="portal-button" disabled={busy} onClick={() => { forget(); onCancel() }}>Cancelar</button>}
			{onSent && <button className="xp-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar reporte'}</button>}
		</div>
	</form>
}
