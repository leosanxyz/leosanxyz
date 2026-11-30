import { useState } from 'react'
import { Dialog } from 'radix-ui'
import { codexText, hasContent, type BugDraft, type BugFile, type BugReport } from '../../shared/bugs'
import { Icon } from '../components/Icon'
import type { PdfAuthor } from './pdf'

export const fileUrl = (file: BugFile) => `/api/portal/bugs/files/${file.id}`

/** Copy for Codex and the PDF, the same two buttons on the form and on a saved report. */
export function ReportActions({ draft, author, at }: { draft: BugDraft; author: PdfAuthor; at?: number }) {
	const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('')
	const empty = !hasContent(draft)
	async function copy() {
		setError('')
		try { await navigator.clipboard.writeText(codexText(draft)); setNotice('Copiado. Pégalo en Codex.') }
		catch { setError('No pude copiarlo. Inténtalo de nuevo.') }
	}
	async function pdf() {
		if (busy) return
		setBusy(true); setError(''); setNotice('')
		try { await (await import('./pdf')).downloadReportPdf(draft, author, at) }
		catch { setError('No pude armar el PDF. Inténtalo de nuevo.') }
		finally { setBusy(false) }
	}
	return <div className="bug-share">
		<button type="button" className="portal-button" disabled={empty} onClick={() => void copy()}>Copiar para Codex</button>
		<button type="button" className="portal-button" disabled={empty || busy} onClick={() => void pdf()}>{busy ? 'Armando PDF…' : 'Descargar PDF'}</button>
		{notice && <p className="bug-share__note" role="status">{notice}</p>}
		{error && <p className="xp-error" role="alert">{error}</p>}
	</div>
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
		<section><h3>Pasos desde que abres el juego</h3>
			<ol className="bug-steps">{report.steps.map((step, index) => <li key={index} data-done={done.has(index) || undefined}>
				{follow ? <button type="button" aria-pressed={done.has(index)} onClick={() => toggle(index)}><b>{index + 1}</b><span>{step}</span></button> : <div><b>{index + 1}</b><span>{step}</span></div>}
			</li>)}</ol>
		</section>
		<div className="bug-report__pair">
			<section><h3>Cuándo NO pasa</h3><p>{report.unless}</p></section>
			<section><h3>Veces seguidas que pasó</h3><p>{report.times}</p></section>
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
