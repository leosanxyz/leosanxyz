import { useMemo, useState } from 'react'
import {
	TRACK_LABELS, agentSummaryText, parseGithubPrUrl,
	type ExamFile, type ExamRecord, type PaFicha, type RpFicha,
} from '../../shared/examen'
import { Icon } from '../components/Icon'
import { BeforeAfterCompare, MediaGallery, MediaLightbox, type LightboxItem } from './ExamMedia'

export const formatHour = (at: number) => new Date(at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false })

function FichaDetails({ exam, onZoom }: { exam: ExamRecord; onZoom?: (file: ExamFile) => void }) {
	const letters = ['A', 'B', 'C']
	if (exam.track === 'rp') {
		const rp: RpFicha = exam.ficha
		return <div className="exam-detail-grid">
			<section>
				<h3>Cosas que notó jugando</h3>
				<ol className="exam-plain-list">{rp.observations.map((item, i) => <li key={i}><b>{i + 1}</b><span>{item}</span></li>)}</ol>
			</section>
			<section>
				<h3>Momento a mejorar</h3>
				<p>{rp.moment}</p>
			</section>
			<section>
				<h3>3 ideas distintas</h3>
				<ol className="exam-plain-list">{rp.ideas.map((item, i) => <li key={letters[i]}><b>{letters[i]}</b><span>{item}</span></li>)}</ol>
			</section>
			<section>
				<h3>Cuál eligió y por qué</h3>
				<p>{rp.choiceReason}</p>
			</section>
			<div className="exam-pair">
				<section>
					<h3>En qué se va a notar</h3>
					<ol className="exam-plain-list">{rp.signals.map((item, i) => <li key={i}><b>{i + 1}</b><span>{item}</span></li>)}</ol>
				</section>
				<section>
					<h3>Qué NO va a tocar</h3>
					<p>{rp.outOfScope}</p>
				</section>
			</div>
			{onZoom && rp.before.length > 0 && <section>
				<h3>Tu antes</h3>
				<MediaGallery files={rp.before} label="Antes" onZoom={onZoom} />
			</section>}
		</div>
	}
	const pa: PaFicha = exam.ficha
	return <div className="exam-detail-grid">
		<section>
			<h3>Ticket de Linear</h3>
			<p>{pa.ticket}</p>
		</section>
		<section>
			<h3>3 formas distintas de resolver «Tu decisión»</h3>
			<ol className="exam-plain-list">{pa.ideas.map((item, i) => <li key={letters[i]}><b>{letters[i]}</b><span>{item}</span></li>)}</ol>
		</section>
		<section>
			<h3>Cuál eligió y por qué</h3>
			<p>{pa.choiceReason}</p>
		</section>
		<div className="exam-pair">
			<section>
				<h3>2 señales concretas</h3>
				<ol className="exam-plain-list">{pa.signals.map((item, i) => <li key={i}><b>{i + 1}</b><span>{item}</span></li>)}</ol>
			</section>
			<section>
				<h3>Fuera de alcance</h3>
				<p>{pa.outOfScope}</p>
			</section>
		</div>
		{onZoom && pa.before.length > 0 && <section>
			<h3>Tu antes</h3>
			<MediaGallery files={pa.before} label="Antes" onZoom={onZoom} />
		</section>}
	</div>
}

/** Collapsible sealed Paso 1 card shown to the student while working on Paso 2, with 1-click agent summary copy. */
export function SealedFichaCard({ exam, defaultOpen = false }: { exam: ExamRecord; defaultOpen?: boolean }) {
	const [open, setOpen] = useState(defaultOpen)
	const [notice, setNotice] = useState('')
	const [zoom, setZoom] = useState<number | null>(null)
	const beforeImages = useMemo<LightboxItem[]>(
		() => exam.ficha.before.filter((f) => f.kind === 'image').map((file, i) => ({ file, caption: `Antes · ${i + 1}` })),
		[exam.ficha.before],
	)
	const headline = exam.track === 'rp' ? exam.ficha.moment : exam.ficha.ticket
	const copyLabel = exam.track === 'rp' ? 'Copiar resumen para Codex' : 'Copiar resumen para tu agente'

	async function copySummary() {
		try {
			await navigator.clipboard.writeText(agentSummaryText(exam.track, exam.ficha))
			setNotice(exam.track === 'rp' ? 'Copiado. Pégalo en tu primer mensaje a Codex.' : 'Copiado. Pégalo en tu primer mensaje a tu agente.')
		} catch {
			setNotice('No pude copiarlo. Inténtalo de nuevo.')
		}
	}

	return <section className="exam-sealed" data-testid="exam-sealed-ficha">
		<div className="exam-sealed__top">
			<div className="exam-sealed__title">
				<span className="exam-badge exam-badge--sealed"><Icon name="lock" size={14} /> Ficha sellada a las {formatHour(exam.fichaSealedAt)}</span>
				<strong>{headline}</strong>
			</div>
			<div className="exam-sealed__actions">
				<button type="button" className="portal-button" onClick={() => void copySummary()}>{copyLabel}</button>
				<button type="button" className="portal-button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Ocultar ficha' : 'Ver ficha'}</button>
			</div>
		</div>
		{notice && <p className="exam-copy-note" role="status">{notice}</p>}
		{open && <div className="exam-sealed__body">
			<FichaDetails exam={exam} onZoom={(file) => {
				const idx = beforeImages.findIndex((item) => item.file.id === file.id)
				if (idx !== -1) setZoom(idx)
			}} />
		</div>}
		<MediaLightbox items={beforeImages} index={zoom} onClose={() => setZoom(null)} onChange={setZoom} />
	</section>
}

/** Full read view of a student's exam, with optional blind mode (Antes/Después side-by-side only) for Leo. */
export function ExamReadView({ exam, blind = false, projector = false, showAgentCopy = false }: {
	exam: ExamRecord
	blind?: boolean
	projector?: boolean
	showAgentCopy?: boolean
}) {
	const [zoom, setZoom] = useState<number | null>(null)
	const [copyNotice, setCopyNotice] = useState('')

	const lightboxItems = useMemo<LightboxItem[]>(() => {
		const list: LightboxItem[] = []
		exam.ficha.before.filter((f) => f.kind === 'image').forEach((file, i) => list.push({ file, caption: `Antes · ${i + 1}` }))
		if (exam.entrega) {
			exam.entrega.after.filter((f) => f.kind === 'image').forEach((file, i) => list.push({ file, caption: `Después · ${i + 1}` }))
			if (!blind) {
				exam.entrega.firstPrompt.filter((f) => f.kind === 'image').forEach((file, i) => list.push({ file, caption: `Primer mensaje · ${i + 1}` }))
			}
		}
		return list
	}, [exam, blind])

	const openZoom = (file: ExamFile) => {
		const idx = lightboxItems.findIndex((item) => item.file.id === file.id)
		if (idx !== -1) setZoom(idx)
	}

	if (blind) {
		return <div className="exam-blind" data-testid="exam-blind-view">
			<p className="exam-blind__hint">Modo ciego activo · solo Antes y Después</p>
			<BeforeAfterCompare before={exam.ficha.before} after={exam.entrega?.after ?? null} large onZoom={openZoom} />
			<MediaLightbox items={lightboxItems} index={zoom} onClose={() => setZoom(null)} onChange={setZoom} />
		</div>
	}

	const pr = exam.track === 'pa' && exam.entrega ? parseGithubPrUrl(exam.entrega.prUrl) : null
	const copyLabel = exam.track === 'rp' ? 'Copiar resumen para Codex' : 'Copiar resumen para tu agente'

	return <article className="exam-read" data-projector={projector || undefined} data-testid="exam-full-view">
		<div className="exam-read__meta">
			<span>{exam.username}</span>
			<span>·</span>
			<span>{TRACK_LABELS[exam.track].full}</span>
			<span>·</span>
			<span>Ficha sellada a las {formatHour(exam.fichaSealedAt)}</span>
			{exam.entregaSentAt && <><span>·</span><span>Entrega a las {formatHour(exam.updatedAt)}</span></>}
			{pr && <a className="exam-pr-link" href={pr.url} target="_blank" rel="noopener noreferrer">PR #{pr.number} ↗</a>}
		</div>

		<section className="exam-section">
			<h2>Antes y después</h2>
			<BeforeAfterCompare before={exam.ficha.before} after={exam.entrega?.after ?? null} onZoom={openZoom} />
		</section>

		<section className="exam-section">
			<div className="exam-section__head">
				<h2>Paso 1 · Ficha previa (sin IA)</h2>
				<span className="exam-badge exam-badge--sealed"><Icon name="lock" size={14} /> Sellada a las {formatHour(exam.fichaSealedAt)}</span>
				{showAgentCopy && <button type="button" className="portal-button" onClick={() => {
					void navigator.clipboard.writeText(agentSummaryText(exam.track, exam.ficha))
						.then(() => setCopyNotice('Resumen copiado.'))
						.catch(() => setCopyNotice('No pude copiarlo.'))
				}}>{copyLabel}</button>}
			</div>
			{copyNotice && <p className="exam-copy-note" role="status">{copyNotice}</p>}
			<FichaDetails exam={exam} />
		</section>

		<section className="exam-section">
			<div className="exam-section__head">
				<h2>Paso 2 · Trabajo con IA y cierre</h2>
				{exam.entrega ? <span className="exam-badge exam-badge--done"><Icon name="check" size={14} /> Entrega lista · {formatHour(exam.updatedAt)}</span>
					: <span className="exam-badge exam-badge--empty">Pendiente</span>}
			</div>
			{!exam.entrega ? <p className="exam-muted">Este alumno selló el Paso 1 y todavía no guarda el Paso 2.</p> : <div className="exam-detail-grid">
				<section>
					<h3>{exam.track === 'rp' ? 'Primer mensaje a Codex' : 'Primer mensaje al agente'}</h3>
					<MediaGallery files={exam.entrega.firstPrompt} label="Primer mensaje" onZoom={openZoom} />
				</section>
				{exam.track === 'rp' ? <section>
					<h3>Bitácora de rondas</h3>
					<div className="exam-rounds-table">
						{exam.entrega.rounds.map((round, index) => <div key={index} className="exam-round-card">
							<b>Ronda {index + 1}</b>
							<dl>
								<div><dt>Pedí</dt><dd>{round.asked}</dd></div>
								<div><dt>Jugué y vi</dt><dd>{round.saw}</dd></div>
								<div><dt>Ajusté o quité</dt><dd>{round.adjusted}</dd></div>
							</dl>
						</div>)}
					</div>
				</section> : <>
					<section>
						<h3>Pasada de cuidado</h3>
						<p>{exam.entrega.careLine}</p>
					</section>
					<section>
						<h3>Pull Request en GitHub</h3>
						<p><a className="exam-pr-anchor" href={exam.entrega.prUrl} target="_blank" rel="noopener noreferrer">{exam.entrega.prUrl} ↗</a></p>
					</section>
				</>}
			</div>}
		</section>

		<MediaLightbox items={lightboxItems} index={zoom} onClose={() => setZoom(null)} onChange={setZoom} />
	</article>
}
