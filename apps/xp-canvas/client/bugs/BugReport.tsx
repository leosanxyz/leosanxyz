import { useState } from 'react'
import { Dialog } from 'radix-ui'
import { FREQUENCY_LABEL, NOTE_MAX, bugStatus, type BugFile, type BugReport, type BugStatus, type BugVerdict } from '../../shared/bugs'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'

export const fileUrl = (file: BugFile) => `/api/portal/bugs/files/${file.id}`
// A report without a verdict is, for the student, sent; for Leo, one he has yet to try.
export const TEACHER_STATUS: Record<BugStatus, string> = { none: 'Sin reporte', sent: 'Por probar', repeated: 'Lo repetí', failed: 'No pude repetirlo' }
export const STUDENT_STATUS: Record<BugStatus, string> = { none: 'Sin enviar', sent: 'Enviado', repeated: 'Leo lo repitió', failed: 'Leo no pudo repetirlo' }

/** What a player said about the case. With `ask`, the line that tells the student what to do with it. */
export function Complaint({ text, ask = false }: { text: string; ask?: boolean }) {
	if (!text) return null
	return <figure className="bug-complaint"><figcaption>Un jugador dijo</figcaption><blockquote>{text}</blockquote>{ask && <p>Tu trabajo es encontrar cuándo pasa y cuándo no.</p>}</figure>
}

/** One of the logo's shapes per state. The one waiting for Leo is the only one that moves. */
export function StatusMark({ status }: { status: BugStatus }) {
	return <i className="bug-mark" data-status={status} aria-hidden="true" />
}

/** The report as it is read. With `follow`, each step is a button: Leo marks the ones he has done while the group watches. */
export function ReportBody({ report, follow = false }: { report: BugReport; follow?: boolean }) {
	// `zoom` is the capture open at full screen, by its place among the captures.
	const [done, setDone] = useState(new Set<number>()), [zoom, setZoom] = useState<number | null>(null)
	const toggle = (index: number) => setDone((previous) => { const next = new Set(previous); if (!next.delete(index)) next.add(index); return next })
	const images = report.evidence.filter((file) => file.kind === 'image'), videos = report.evidence.filter((file) => file.kind === 'video')
	const turn = (by: number) => setZoom((at) => at === null ? at : (at + by + images.length) % images.length)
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
			<div className="bug-shots">{images.map((file, index) => <button type="button" key={file.id} onClick={() => setZoom(index)} aria-label={`Ver la captura ${index + 1} en grande`}><img src={fileUrl(file)} alt={`Captura ${index + 1}`} /></button>)}</div>
			{videos.map((file) => <video className="bug-video" key={file.id} src={fileUrl(file)} controls preload="metadata" />)}
		</section>
		<Dialog.Root open={zoom !== null} onOpenChange={(open) => { if (!open) setZoom(null) }}><Dialog.Portal>
			<Dialog.Overlay className="bug-zoom-scrim" />
			<Dialog.Content className="bug-zoom" aria-describedby={undefined} onClick={() => setZoom(null)} onKeyDown={(event) => { if (event.key === 'ArrowRight') turn(1); else if (event.key === 'ArrowLeft') turn(-1) }}>
				<Dialog.Title className="xp-sr-only">Captura en grande</Dialog.Title>
				{zoom !== null && images[zoom] && <img src={fileUrl(images[zoom])} alt={`Captura ${zoom + 1}`} />}
				<Dialog.Close className="xp-icon-button bug-zoom__close" aria-label="Cerrar"><Icon name="close" /></Dialog.Close>
				{zoom !== null && images.length > 1 && <div className="bug-zoom__turn" onClick={(event) => event.stopPropagation()}>
					<button className="xp-icon-button" aria-label="Captura anterior" onClick={() => turn(-1)}><Icon name="back" /></button>
					<span>{zoom + 1} de {images.length}</span>
					<button className="xp-icon-button" aria-label="Captura siguiente" onClick={() => turn(1)}><Icon name="chevron" /></button>
				</div>}
			</Dialog.Content>
		</Dialog.Portal></Dialog.Root>
	</article>
}

/** The case and its author, for the shell's heading. */
export function ReadingTitle({ report }: { report: BugReport }) {
	return <><span className="bug-tile">{report.caseNumber}</span>{report.author}</>
}

export function ReadingState({ report }: { report: BugReport }) {
	const status = bugStatus(report)
	return <span className="bug-state" data-status={status}><StatusMark status={status} />{TEACHER_STATUS[status]}</span>
}

/** Leo following a report live: type sized for a stream, each step to mark, and the verdict always at hand under the report. */
export function Reading({ report, onChange }: { report: BugReport; onChange: (report: BugReport) => void }) {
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
	return <div className="bug-read" data-testid="bug-read">
		<Complaint text={report.complaint} />
		<ReportBody report={report} follow />
		<footer className="bug-verdict">
			{error && <p className="xp-error" role="alert">{error}</p>}
			<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={NOTE_MAX} placeholder="Nota (opcional)" aria-label="Nota" />
			<div className="bug-verdict__buttons">
				<button data-verdict="repeated" aria-pressed={report.verdict === 'repeated'} disabled={busy} onClick={() => void decide('repeated')}><StatusMark status="repeated" />Lo repetí</button>
				<button data-verdict="failed" aria-pressed={report.verdict === 'failed'} disabled={busy} onClick={() => void decide('failed')}><StatusMark status="failed" />No pude repetirlo</button>
			</div>
		</footer>
	</div>
}
