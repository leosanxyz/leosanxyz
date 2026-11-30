import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { BugReport, BugsState, BugsStudentState, BugsTeacherState } from '../../shared/bugs'
import { LibraryShell } from '../boards/LibraryShell'
import { useBoardLibrary } from '../boards/useBoardLibrary'
import { boardViewPath } from '../boards/useBoardView'
import { navigate } from '../navigation'
import { portalRequest } from '../portal/api'
import { BugForm } from './BugForm'
import { ReportActions, ReportBody } from './BugReport'
import './bugs.css'

const REFRESH_MS = 10_000
const GROUP_KEY = 'xp-bugs-group'
/** The shell's main column is what scrolls, not the window. */
const toTop = () => document.querySelector('.board-main')?.scrollTo(0, 0)
/** «a las 11:35 p.m.» or «a la 1:05 p.m.». The time's own period ends the sentence. */
const arrival = (at: number) => `${new Date(at).getHours() % 12 === 1 ? 'a la' : 'a las'} ${new Date(at).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true })}`
const evidenceCount = (count: number) => count === 1 ? '1 evidencia' : `${count} evidencias`

function Shell({ children, title = 'Reporte de bug', actions, onBack }: { children: ReactNode; title?: ReactNode; actions?: ReactNode; onBack: () => void }) {
	const { library } = useBoardLibrary()
	return <LibraryShell title={title} view="bugs" folders={library?.folders ?? []} onViewChange={(view) => navigate(boardViewPath(view))} onBack={onBack} actions={actions} testId="bugs">{children}</LibraryShell>
}

/** `/bugs` for everyone: a student writes the report of a bug in their own game; Leo gets the group's list, each report to read, and the form to show. */
export default function Bugs({ path }: { path: string }) {
	const [state, setState] = useState<BugsState | null>(null), [error, setError] = useState('')
	const load = useCallback(async () => { setState(await portalRequest<BugsState>('bugs')); setError('') }, [])
	useEffect(() => {
		void load().catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude cargar los reportes.'))
		// Reports arrive during class without anyone reloading. A form being written keeps its own text.
		const timer = window.setInterval(() => { if (!document.hidden) void load().catch(() => {}) }, REFRESH_MS)
		return () => clearInterval(timer)
	}, [load])
	const [, page] = /^\/bugs(?:\/(formulario|[a-f0-9-]{36}))?\/?$/.exec(path) ?? []
	if (!state) return <Shell onBack={() => navigate('/')}>{error && <p className="xp-error" role="alert">{error}</p>}</Shell>
	if (state.role === 'student') return <OwnReport state={state} reload={load} />
	if (page === 'formulario') return <Shell onBack={() => navigate('/bugs')} title="Reporte de bug, vista previa"><div className="bug-page"><BugForm initial={null} /></div></Shell>
	if (page) return <StudentReport key={page} userId={page} />
	return <TeacherList state={state} />
}

/** The student's report: the form until it is saved, then the report with the way back into the form. */
function OwnReport({ state, reload }: { state: BugsStudentState; reload: () => Promise<void> }) {
	const [editing, setEditing] = useState(false)
	const { report } = state
	return <Shell onBack={() => navigate('/')}><div className="bug-page">
		{!report || editing
			? <BugForm initial={report} onSent={() => { void reload().then(() => { setEditing(false); toTop() }) }} onCancel={report ? () => setEditing(false) : undefined} />
			: <>
				<div className="bug-outcome" role="status">
					<div><strong>Guardado</strong><p>Leo ya lo puede ver. Lo guardaste {arrival(report.updatedAt)}</p></div>
					<button className="portal-button" onClick={() => setEditing(true)}>Editar</button>
				</div>
				<ReportActions draft={report} author={{ name: report.author, username: report.username }} at={report.updatedAt} />
				<ReportBody report={report} />
			</>}
	</div></Shell>
}

/** Leo reading a student's report, sized to project. It does not refresh on its own: the text must not change under him while he follows it. */
function StudentReport({ userId }: { userId: string }) {
	const [report, setReport] = useState<BugReport | null | undefined>(undefined), [error, setError] = useState('')
	useEffect(() => {
		void portalRequest<{ report: BugReport | null }>(`bugs/reports/${userId}`).then((result) => setReport(result.report)).catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude abrir el reporte.'))
	}, [userId])
	const back = () => navigate('/bugs')
	if (report) return <Shell onBack={back} title={report.author} actions={<ReportActions draft={report} author={{ name: report.author, username: report.username }} at={report.updatedAt} />}>
		<div className="bug-read" data-testid="bug-read"><p className="bug-read__when">{report.username} · guardado {arrival(report.updatedAt)}</p><ReportBody report={report} follow /></div>
	</Shell>
	return <Shell onBack={back}>{error ? <p className="xp-error" role="alert">{error}</p> : report === null && <p className="board-empty">Este alumno todavía no tiene reporte.</p>}</Shell>
}

function TeacherList({ state }: { state: BugsTeacherState }) {
	// The group with the most reports is the one in class. Leo's own choice, once made, stays.
	const [group, setGroup] = useState(() => {
		let saved: string | null = null
		try { saved = localStorage.getItem(GROUP_KEY) } catch { /* No storage: start from the busiest group. */ }
		if (saved !== null && (saved === '' || state.groups.some((item) => item.id === saved))) return saved
		const reports = (id: string) => state.students.filter((student) => student.groupId === id && student.report).length
		return [...state.groups].sort((a, b) => reports(b.id) - reports(a.id))[0]?.id ?? ''
	})
	const choose = (next: string) => { setGroup(next); try { localStorage.setItem(GROUP_KEY, next) } catch { /* The choice lasts for this visit. */ } }
	const rows = state.students.filter((student) => (student.groupId ?? '') === group)
	const received = rows.filter((student) => student.report).sort((a, b) => a.report!.updatedAt - b.report!.updatedAt)
	const missing = rows.filter((student) => !student.report)
	return <Shell onBack={() => navigate('/')} actions={<>
		<button className="portal-button" onClick={() => navigate('/bugs/formulario')}>Ver el formulario</button>
		{state.groups.length > 0 && <label className="bug-group">Grupo <select value={group} onChange={(event) => choose(event.target.value)}>
			{state.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
			{state.students.some((student) => !student.groupId) && <option value="">Sin grupo</option>}
		</select></label>}
	</>}>
		{received.length > 0 && <section className="bug-list" aria-label="Recibidos"><h2>Recibidos <span>{received.length}</span></h2>
			<div className="bug-grid">{received.map((student) => <button key={student.id} className="bug-cell" onClick={() => navigate(`/bugs/${student.id}`)}>
				<strong>{student.name}</strong><small>{student.report!.title}</small><span className="bug-cell__meta">{arrival(student.report!.updatedAt)} · {evidenceCount(student.report!.files)}</span>
			</button>)}</div>
		</section>}
		{missing.length > 0 && <section className="bug-list" aria-label="Sin reporte"><h2>Sin reporte <span>{missing.length}</span></h2>
			<div className="bug-grid">{missing.map((student) => <div key={student.id} className="bug-cell" data-empty><strong>{student.name}</strong></div>)}</div>
		</section>}
		{!rows.length && <p className="board-empty">Este grupo no tiene alumnos.</p>}
	</Shell>
}
