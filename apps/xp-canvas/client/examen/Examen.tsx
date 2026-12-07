import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
	TRACK_LABELS, parseGithubPrUrl,
	type ExamRecord, type ExamState, type ExamStudentState, type ExamTeacherState, type ExamTeacherStudent, type ExamTrack,
} from '../../shared/examen'
import { LibraryShell } from '../boards/LibraryShell'
import { useBoardLibrary } from '../boards/useBoardLibrary'
import { boardViewPath } from '../boards/useBoardView'
import { Icon } from '../components/Icon'
import { navigate } from '../navigation'
import { portalRequest } from '../portal/api'
import { EntregaForm } from './EntregaForm'
import { ExamReadView, SealedFichaCard, formatHour } from './ExamView'
import { FichaForm } from './FichaForm'
import './examen.css'

const REFRESH_MS = 10_000
const GROUP_KEY = 'xp-examen-group'
const toTop = () => document.querySelector('.board-main')?.scrollTo(0, 0)
const fileCountLabel = (count: number) => count === 1 ? '1 archivo' : `${count} archivos`

function Shell({ children, title = 'Examen final', actions, onBack }: { children: ReactNode; title?: ReactNode; actions?: ReactNode; onBack: () => void }) {
	const { library } = useBoardLibrary()
	return <LibraryShell title={title} view="examen" folders={library?.folders ?? []} onViewChange={(view) => navigate(boardViewPath(view))} onBack={onBack} actions={actions} testId="examen">{children}</LibraryShell>
}

function PdfButton({ exam }: { exam: ExamRecord }) {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')
	async function run() {
		if (busy) return
		setBusy(true)
		setError('')
		try { await (await import('./pdf')).downloadExamPdf(exam) }
		catch { setError('No pude armar el PDF.') }
		finally { setBusy(false) }
	}
	return <>
		<button type="button" className="portal-button exam-icon-btn" disabled={busy} onClick={() => void run()}>
			<Icon name="download" size={18} /><span>{busy ? 'Armando PDF…' : 'Descargar PDF'}</span>
		</button>
		{error && <span className="xp-error" role="alert">{error}</span>}
	</>
}

/** `/examen`: two-step student exam workflow, or Leo's Recibidos list, blind-mode reader and form previews. */
export default function Examen({ path }: { path: string }) {
	const [state, setState] = useState<ExamState | null>(null)
	const [error, setError] = useState('')
	const load = useCallback(async () => {
		setState(await portalRequest<ExamState>('examen'))
		setError('')
	}, [])
	useEffect(() => {
		void load().catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude cargar el examen.'))
		const timer = window.setInterval(() => { if (!document.hidden) void load().catch(() => {}) }, REFRESH_MS)
		return () => clearInterval(timer)
	}, [load])

	const previewMatch = /^\/examen\/vista\/(rp|pa)\/?$/.exec(path)
	const studentMatch = /^\/examen\/([a-f0-9-]{36})\/?$/.exec(path)

	if (!state) return <Shell onBack={() => navigate('/')}>{error && <p className="xp-error" role="alert">{error}</p>}</Shell>
	if (state.role === 'student') return <OwnExam state={state} onUpdated={(exam) => { setState({ ...state, exam }); toTop() }} />
	if (previewMatch) return <PreviewExam track={previewMatch[1] as ExamTrack} />
	if (studentMatch) return <StudentExam key={studentMatch[1]} userId={studentMatch[1]} />
	return <TeacherList state={state} />
}

function StepRail({ step, sealedAt, deliveredAt }: { step: 1 | 2 | 'done'; sealedAt?: number; deliveredAt?: number | null }) {
	return <ol className="exam-steps" aria-label="Pasos del examen">
		<li data-state={step === 1 ? 'active' : 'done'}>
			<span className="exam-steps__num">{step === 1 ? '1' : <Icon name="lock" size={14} />}</span>
			<div>
				<strong>Paso 1 · Ficha previa (sin IA)</strong>
				<small>{sealedAt ? `Sellada a las ${formatHour(sealedAt)}` : 'Llena y sella antes de abrir IA'}</small>
			</div>
		</li>
		<li data-state={step === 1 ? 'locked' : step === 2 ? 'active' : 'done'}>
			<span className="exam-steps__num">{step === 'done' ? <Icon name="check" size={14} /> : '2'}</span>
			<div>
				<strong>Paso 2 · Trabajo con IA y cierre</strong>
				<small>{deliveredAt ? `Guardada a las ${formatHour(deliveredAt)}` : step === 1 ? 'Se desbloquea al sellar el Paso 1' : 'Editable hasta que termine la clase'}</small>
			</div>
		</li>
	</ol>
}

function OwnExam({ state, onUpdated }: { state: ExamStudentState; onUpdated: (exam: ExamRecord) => void }) {
	const [chosenTrack, setChosenTrack] = useState<ExamTrack | null>(state.detectedTrack)
	const [editingEntrega, setEditingEntrega] = useState(false)
	const { exam } = state
	const track: ExamTrack | null = exam ? exam.track : (state.detectedTrack ?? chosenTrack)

	// Step 1 not sealed yet and no group-detected track: let student pick between RP and PA/TE.
	if (!exam && !track) {
		return <Shell onBack={() => navigate('/')} title="Examen final">
			<div className="exam-page">
				<StepRail step={1} />
				<section className="exam-track-picker" aria-label="Elige tu materia">
					<h2>Elige tu materia</h2>
					<p>No tienes un grupo asignado para detectar tu formulario. Elige tu clase antes de empezar el Paso 1.</p>
					<div className="exam-track-grid">
						<button type="button" className="exam-track-card" onClick={() => setChosenTrack('rp')}>
							<strong>{TRACK_LABELS.rp.full}</strong>
							<span>5 cosas que notas jugando, 3 ideas, bitácora con Codex, Antes y Después.</span>
						</button>
						<button type="button" className="exam-track-card" onClick={() => setChosenTrack('pa')}>
							<strong>{TRACK_LABELS.pa.full}</strong>
							<span>Ticket de Linear, 3 opciones, línea de Cuidado, PR en GitHub, Antes y Después.</span>
						</button>
					</div>
				</section>
			</div>
		</Shell>
	}

	const activeTrack = track!
	const step: 1 | 2 | 'done' = !exam ? 1 : (!exam.entrega || editingEntrega) ? 2 : 'done'

	return <Shell onBack={() => navigate('/')} title="Examen final" actions={exam?.entrega && !editingEntrega ? <PdfButton exam={exam} /> : undefined}>
		<div className="exam-page">
			<div className="exam-track-bar">
				<span className="exam-track-pill">{TRACK_LABELS[activeTrack].full}</span>
				{!exam && !state.detectedTrack && <button type="button" className="portal-link exam-track-change" onClick={() => setChosenTrack(null)}>Cambiar materia</button>}
			</div>

			<StepRail step={step} sealedAt={exam?.fichaSealedAt} deliveredAt={exam?.entrega ? exam.updatedAt : null} />

			{!exam && <FichaForm key={activeTrack} track={activeTrack} onSealed={onUpdated} />}

			{exam && (!exam.entrega || editingEntrega) && <>
				<SealedFichaCard exam={exam} />
				<section className="exam-step-box">
					<h2>Paso 2 · Trabajo con IA y cierre</h2>
					<EntregaForm
						key={`${exam.track}-${editingEntrega ? 'edit' : 'new'}`}
						track={exam.track}
						initial={exam.entrega}
						paFicha={exam.track === 'pa' ? exam.ficha : undefined}
						onSaved={(saved) => { setEditingEntrega(false); onUpdated(saved) }}
						onCancel={exam.entrega ? () => setEditingEntrega(false) : undefined}
					/>
				</section>
			</>}

			{exam && exam.entrega && !editingEntrega && <>
				<div className="exam-outcome" role="status">
					<div>
						<strong>Entrega guardada</strong>
						<p>Leo ya la puede ver. Ficha sellada a las {formatHour(exam.fichaSealedAt)} · Entrega guardada a las {formatHour(exam.updatedAt)}.</p>
					</div>
					<button type="button" className="portal-button exam-icon-btn" onClick={() => setEditingEntrega(true)}>
						<Icon name="edit" size={16} /><span>Editar entrega</span>
					</button>
				</div>
				<ExamReadView exam={exam} showAgentCopy />
			</>}
		</div>
	</Shell>
}

function StudentExam({ userId }: { userId: string }) {
	const [exam, setExam] = useState<ExamRecord | null | undefined>(undefined)
	const [error, setError] = useState('')
	const [blind, setBlind] = useState(false)

	useEffect(() => {
		void portalRequest<{ exam: ExamRecord | null }>(`examen/entregas/${userId}`)
			.then((result) => setExam(result.exam))
			.catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude abrir la entrega.'))
	}, [userId])

	const back = () => navigate('/examen')
	if (exam) {
		return <Shell onBack={back} title={exam.author} actions={<>
			<button type="button" className="portal-button exam-icon-btn exam-blind-toggle" aria-pressed={blind} onClick={() => setBlind((v) => !v)}>
				<Icon name="eye" size={18} /><span>Modo ciego</span>
			</button>
			<PdfButton exam={exam} />
		</>}>
			<div className={blind ? 'exam-read-shell exam-read-shell--wide' : 'exam-read-shell'}>
				<ExamReadView exam={exam} blind={blind} projector />
			</div>
		</Shell>
	}
	return <Shell onBack={back} title="Examen final">
		{error ? <p className="xp-error" role="alert">{error}</p> : exam === null && <p className="board-empty">Este alumno todavía no sella su ficha.</p>}
	</Shell>
}

function PreviewExam({ track }: { track: ExamTrack }) {
	const [step, setStep] = useState<1 | 2>(1)
	const other: ExamTrack = track === 'rp' ? 'pa' : 'rp'
	return <Shell onBack={() => navigate('/examen')} title={`Examen · Vista previa (${TRACK_LABELS[track].short})`} actions={<>
		<button type="button" className="portal-button" onClick={() => navigate(`/examen/vista/${other}`)}>
			Ver formulario {TRACK_LABELS[other].short}
		</button>
	</>}>
		<div className="exam-page">
			<div className="exam-preview-bar" role="status">
				<span>Vista previa para clase · nada se guarda en el servidor.</span>
				<div className="exam-preview-tabs" role="tablist" aria-label="Paso en vista previa">
					<button type="button" role="tab" aria-selected={step === 1} className="portal-button" onClick={() => setStep(1)}>Paso 1 · Ficha previa</button>
					<button type="button" role="tab" aria-selected={step === 2} className="portal-button" onClick={() => setStep(2)}>Paso 2 · Entrega</button>
				</div>
			</div>
			{step === 1 ? <FichaForm key={`prev-1-${track}`} track={track} preview /> : <EntregaForm key={`prev-2-${track}`} track={track} initial={null} preview />}
		</div>
	</Shell>
}

function StudentCard({ student }: { student: ExamTeacherStudent }) {
	const { exam } = student
	const pr = exam?.prUrl ? parseGithubPrUrl(exam.prUrl) : null
	if (!exam) {
		return <div className="exam-cell" data-status="empty">
			<div className="exam-cell__head">
				<strong>{student.name}</strong>
				<span className="exam-badge exam-badge--empty">Sin empezar</span>
			</div>
			<span className="exam-cell__meta">{student.username}</span>
		</div>
	}
	const ready = exam.status === 'entrega'
	return <div className="exam-cell" data-status={ready ? 'entrega' : 'ficha'}>
		<button type="button" className="exam-cell__open" onClick={() => navigate(`/examen/${student.id}`)}>
			<div className="exam-cell__head">
				<strong>{student.name}</strong>
				<span className={ready ? 'exam-badge exam-badge--done' : 'exam-badge exam-badge--sealed'}>
					{ready ? `Entrega lista · ${formatHour(exam.updatedAt)}` : `Ficha sellada · ${formatHour(exam.fichaSealedAt)}`}
				</span>
			</div>
			<small className="exam-cell__headline">{exam.headline}</small>
			<span className="exam-cell__meta">
				{student.username} · {TRACK_LABELS[exam.track].short} · {fileCountLabel(exam.files)}
			</span>
		</button>
		{pr && <div className="exam-cell__foot">
			<a className="exam-pr-link" href={pr.url} target="_blank" rel="noopener noreferrer">PR #{pr.number} ↗</a>
		</div>}
	</div>
}

function TeacherList({ state }: { state: ExamTeacherState }) {
	const [group, setGroup] = useState(() => {
		let saved: string | null = null
		try { saved = localStorage.getItem(GROUP_KEY) } catch { /* Start from busiest group. */ }
		if (saved !== null && (saved === '' || state.groups.some((item) => item.id === saved))) return saved
		const activity = (id: string) => state.students.filter((student) => student.groupId === id && student.exam).length
		return [...state.groups].sort((a, b) => activity(b.id) - activity(a.id))[0]?.id ?? ''
	})
	const choose = (next: string) => {
		setGroup(next)
		try { localStorage.setItem(GROUP_KEY, next) } catch { /* Lasts for this visit. */ }
	}
	const rows = state.students.filter((student) => (student.groupId ?? '') === group)
	const delivered = rows.filter((s) => s.exam?.status === 'entrega').sort((a, b) => a.exam!.updatedAt - b.exam!.updatedAt)
	const sealedOnly = rows.filter((s) => s.exam?.status === 'ficha').sort((a, b) => a.exam!.fichaSealedAt - b.exam!.fichaSealedAt)
	const pending = rows.filter((s) => !s.exam)

	return <Shell onBack={() => navigate('/')} title="Examen · Recibidos" actions={<>
		<button type="button" className="portal-button" onClick={() => navigate('/examen/vista/rp')}>Ver formulario RP</button>
		<button type="button" className="portal-button" onClick={() => navigate('/examen/vista/pa')}>Ver formulario PA y TE</button>
		{state.groups.length > 0 && <label className="exam-group">Grupo <select aria-label="Grupo" value={group} onChange={(event) => choose(event.target.value)}>
			{state.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
			{state.students.some((student) => !student.groupId) && <option value="">Sin grupo</option>}
		</select></label>}
	</>}>
		{rows.length > 0 && <div className="exam-summary-strip" aria-label="Estado de entregas">
			<span className="exam-badge exam-badge--done">{delivered.length} {delivered.length === 1 ? 'entrega lista' : 'entregas listas'}</span>
			<span className="exam-badge exam-badge--sealed">{sealedOnly.length} {sealedOnly.length === 1 ? 'ficha sellada' : 'fichas selladas'}</span>
			<span className="exam-badge exam-badge--empty">{pending.length} sin empezar</span>
		</div>}

		{delivered.length > 0 && <section className="exam-list" aria-label="Entregas listas">
			<h2>Entregas listas <span>{delivered.length}</span></h2>
			<div className="exam-grid">{delivered.map((student) => <StudentCard key={student.id} student={student} />)}</div>
		</section>}

		{sealedOnly.length > 0 && <section className="exam-list" aria-label="Fichas selladas">
			<h2>En Paso 2 · Ficha sellada <span>{sealedOnly.length}</span></h2>
			<div className="exam-grid">{sealedOnly.map((student) => <StudentCard key={student.id} student={student} />)}</div>
		</section>}

		{pending.length > 0 && <section className="exam-list" aria-label="Sin empezar">
			<h2>Sin empezar <span>{pending.length}</span></h2>
			<div className="exam-grid">{pending.map((student) => <StudentCard key={student.id} student={student} />)}</div>
		</section>}

		{!rows.length && <p className="board-empty">Este grupo no tiene alumnos.</p>}
	</Shell>
}
