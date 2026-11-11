import { useState } from 'react'
import { Dialog } from 'radix-ui'
import { FREQUENCY_LABEL, NOTE_MAX, bugStatus, type BugFile, type BugReport, type BugStatus, type BugVerdict } from '../../shared/bugs'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'

export const fileUrl = (file: BugFile) => `/api/portal/bugs/files/${file.id}`
export const TEACHER_STATUS: Record<BugStatus, string> = { none: 'Sin reporte', sent: 'Enviado', repeated: 'Lo repetí', failed: 'No pude repetirlo' }
export const STUDENT_STATUS: Record<BugStatus, string> = { none: 'Sin enviar', sent: 'Enviado', repeated: 'Leo lo repitió', failed: 'Leo no pudo repetirlo' }

/** One of the logo's shapes per state. The one waiting for Leo is the only one that moves. */
export function StatusMark({ status }: { status: BugStatus }) {
	return <i className="bug-mark" data-status={status} aria-hidden="true" />
}

/** The report as it is read. With `follow`, each step is a button: Leo marks the ones he has done while the group watches. */
export function ReportBody({ report, follow = false }: { report: BugReport; follow?: boolean }) {
	const [done, setDone] = useState(new Set<number>()), [zoom, setZoom] = useState<BugFile | null>(null)
	const toggle = (index: number) => setDone((previous) => { const next = new Set(previous); if (!next.delete(index)) next.add(index); return next })
	const images = report.evidence.filter((file) => file.kind === 'image'), videos = report.evidence.filter((file) => file.kind === 'video')
	return <article className="bug-report" data-follow={follow || undefined}>
		<h2 className="bug-report__title">{report.title}</h2>
		<div className="bug-report__pair">
			<section><h3>Qué pasa</h3><p>{report.actual}</p></section>
			<section><h3>Qué debería pasar</h3><p>{report.expected}</p></section>
		</div>
		<section><h3>Pasos para repetirlo</h3>
			<ol className="bug-steps">{report.steps.map((step, index) => <li key={index} data-done={done.has(index) || undefined}>
				{follow ? <button type="button" aria-pressed={done.has(index)} onClick={() => toggle(index)}><b>{index + 1}</b><span>{step}</span></button> : <div><b>{index + 1}</b><span>{step}</span></div>}
			</li>)}</ol>
		</section>
		<div className="bug-report__pair">
			<section><h3>Cuándo no pasa</h3><p>{report.unless}</p></section>
			<section><h3>Cada cuánto pasa</h3><p>{FREQUENCY_LABEL[report.frequency]}</p></section>
		</div>
		<section><h3>Evidencia</h3>
			<div className="bug-shots">{images.map((file, index) => <button type="button" key={file.id} onClick={() => setZoom(file)} aria-label={`Ver la captura ${index + 1} en grande`}><img src={fileUrl(file)} alt={`Captura ${index + 1}`} /></button>)}</div>
			{videos.map((file) => <video className="bug-video" key={file.id} src={fileUrl(file)} controls preload="metadata" />)}
		</section>
		<Dialog.Root open={zoom !== null} onOpenChange={(open) => { if (!open) setZoom(null) }}><Dialog.Portal>
			<Dialog.Overlay className="bug-zoom-scrim" />
			<Dialog.Content className="bug-zoom" aria-describedby={undefined} onClick={() => setZoom(null)}>
				<Dialog.Title className="xp-sr-only">Captura en grande</Dialog.Title>
				{zoom && <img src={fileUrl(zoom)} alt="" />}
			</Dialog.Content>
		</Dialog.Portal></Dialog.Root>
	</article>
}

/** Leo's screen for following a report live: the whole width, type sized for a stream, and the verdict always at hand. */
export function Reading({ report, onBack, onEdit, onChange }: { report: BugReport; onBack: () => void; onEdit?: () => void; onChange: (report: BugReport) => void }) {
	const [note, setNote] = useState(report.note), [busy, setBusy] = useState(false), [error, setError] = useState('')
	async function decide(verdict: BugVerdict) {
		if (busy) return
		setBusy(true); setError('')
		// Pressing the verdict that is already set takes it back, unless the note changed: then it saves the note.
		const next = report.verdict === verdict && note.trim() === report.note ? null : verdict
		try { onChange((await portalRequest<{ report: BugReport }>(`bugs/reports/${report.userId}/${report.caseNumber}/verdict`, 'POST', { verdict: next, note, revision: report.revision })).report) }
		catch (cause) { setError(cause instanceof Error ? cause.message : 'No pude guardar eso.') }
		finally { setBusy(false) }
	}
	const status = bugStatus(report)
	return <main className="bug-read" data-testid="bug-read">
		<header className="bug-read__bar">
			<button className="xp-icon-button" aria-label="Volver a la lista" title="Volver a la lista" onClick={onBack}><Icon name="arrowLeft" /></button>
			<span className="bug-tile">{report.caseNumber}</span>
			<strong>{report.author}</strong>
			<span className="bug-state" data-status={status}><StatusMark status={status} />{TEACHER_STATUS[status]}</span>
			{onEdit && <button className="portal-button" onClick={onEdit}>Corregir</button>}
		</header>
		<ReportBody report={report} follow />
		<footer className="bug-verdict">
			{error && <p className="xp-error" role="alert">{error}</p>}
			<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={NOTE_MAX} placeholder="Nota (opcional)" aria-label="Nota" />
			<button data-verdict="repeated" aria-pressed={report.verdict === 'repeated'} disabled={busy} onClick={() => void decide('repeated')}>Lo repetí</button>
			<button data-verdict="failed" aria-pressed={report.verdict === 'failed'} disabled={busy} onClick={() => void decide('failed')}>No pude repetirlo</button>
		</footer>
	</main>
}
