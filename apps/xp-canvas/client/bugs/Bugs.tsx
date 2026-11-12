import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { DEMO_CASES, bugStatus, type BugCase, type BugReport, type BugStatus, type BugSummary, type BugsState, type BugsStudentState, type BugsTeacherState } from '../../shared/bugs'
import { LibraryShell } from '../boards/LibraryShell'
import { useBoardLibrary } from '../boards/useBoardLibrary'
import { boardViewPath } from '../boards/useBoardView'
import { navigate } from '../navigation'
import { portalRequest } from '../portal/api'
import { BugForm } from './BugForm'
import { Complaint, Reading, ReadingState, ReadingTitle, ReportBody, STUDENT_STATUS, StatusMark, TEACHER_STATUS } from './BugReport'
import './bugs.css'

const REFRESH_MS = 10_000
const GROUP_KEY = 'xp-bugs-group'
/** The shell's main column is what scrolls, not the window. */
const toTop = () => document.querySelector('.board-main')?.scrollTo(0, 0)
/** «a las 11:35 p.m.» or «a la 1:05 p.m.». The time's own period ends the sentence. */
const arrival = (at: number) => `${new Date(at).getHours() % 12 === 1 ? 'a la' : 'a las'} ${new Date(at).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true })}`

function Shell({ children, title = 'Caza de bugs', actions, onBack }: { children: ReactNode; title?: ReactNode; actions?: ReactNode; onBack: () => void }) {
	const { library } = useBoardLibrary()
	return <LibraryShell title={title} view="bugs" folders={library?.folders ?? []} onViewChange={(view) => navigate(boardViewPath(view))} onBack={onBack} actions={actions} testId="bugs">{children}</LibraryShell>
}

/** `/bugs` for everyone: a student gets their case and its report; Leo gets the group's list, each report to read, and his own examples. */
export default function Bugs({ path }: { path: string }) {
	const [state, setState] = useState<BugsState | null>(null), [error, setError] = useState('')
	const load = useCallback(async () => { setState(await portalRequest<BugsState>('bugs')); setError('') }, [])
	useEffect(() => {
		void load().catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude cargar la caza de bugs.'))
		// Reports and verdicts arrive during class without anyone reloading. A form being written keeps its own text.
		const timer = window.setInterval(() => { if (!document.hidden) void load().catch(() => {}) }, REFRESH_MS)
		return () => clearInterval(timer)
	}, [load])
	const [, caseNumber, userId] = /^\/bugs(?:\/(\d{1,2}))?(?:\/([a-f0-9-]{36}))?\/?$/.exec(path) ?? []
	const number = caseNumber ? Number(caseNumber) : null
	if (!state) return <Shell onBack={() => navigate('/')}>{error && <p className="xp-error" role="alert">{error}</p>}</Shell>
	if (state.role === 'student') return <StudentBugs state={state} number={number} onChange={setState} reload={load} />
	if (number && userId) return <StudentReport key={`${userId}/${number}`} userId={userId} number={number} reload={load} />
	if (number && DEMO_CASES.includes(number)) return <Demo key={number} number={number} complaint={state.demos.find((demo) => demo.number === number)?.complaint ?? ''} reload={load} />
	return <TeacherList state={state} />
}

function CaseHeading({ number, children }: { number: number; children: ReactNode }) {
	return <div className="bug-case"><span className="bug-tile">{number}</span><div>{children}<p>En el juego escribe <code>/caso {number}</code></p></div></div>
}

function StudentBugs({ state, number, onChange, reload }: { state: BugsStudentState; number: number | null; onChange: (state: BugsState) => void; reload: () => Promise<void> }) {
	const [busy, setBusy] = useState(false), [error, setError] = useState('')
	// Without a number in the address, the case on screen is the newest one.
	const current = state.cases.find((item) => item.number === number) ?? state.cases.at(-1)
	async function another() {
		if (busy) return
		setBusy(true); setError('')
		try { const next = await portalRequest<BugsStudentState>('bugs/cases', 'POST'); onChange(next); navigate(`/bugs/${next.cases.at(-1)?.number}`) }
		catch (cause) { setError(cause instanceof Error ? cause.message : 'No pude darte otro caso.') }
		finally { setBusy(false) }
	}
	return <Shell onBack={() => navigate('/')}>
		{!current ? <p className="board-empty">Ya no quedan casos libres. Avísale a Leo.</p> : <div className="bug-page">
			{state.cases.length > 1 && <nav className="bug-tabs" aria-label="Tus casos">{state.cases.map((item) => <button key={item.number} aria-current={item.number === current.number ? 'page' : undefined} onClick={() => navigate(`/bugs/${item.number}`)}>Caso {item.number}</button>)}</nav>}
			<CaseHeading number={current.number}><h2>Tu caso es el {current.number}</h2></CaseHeading>
			<Complaint text={current.complaint} ask />
			<OwnCase key={current.number} item={current} reload={reload}>
				{state.canTakeAnother && current === state.cases.at(-1) && <button className="portal-button" disabled={busy} onClick={() => void another()}>Quiero otro caso</button>}
			</OwnCase>
			{error && <p className="xp-error" role="alert">{error}</p>}
		</div>}
	</Shell>
}

/** A student's case: the form until the report is sent, then the report with its state and the way back into the form. */
function OwnCase({ item, reload, children }: { item: BugCase; reload: () => Promise<void>; children?: ReactNode }) {
	const [editing, setEditing] = useState(false)
	const { report } = item
	if (!report || editing) return <BugForm number={item.number} initial={report} onSent={() => { void reload().then(() => { setEditing(false); toTop() }) }} onCancel={report ? () => setEditing(false) : undefined} />
	const status = bugStatus(report)
	return <>
		<div className="bug-outcome" data-status={status} role="status">
			<div><strong><StatusMark status={status} />{STUDENT_STATUS[status]}</strong>
				{status === 'sent' ? <p>Leo lo va a seguir tal cual en clase. Llegó {arrival(report.updatedAt)}</p> : report.note && <p>{report.note}</p>}
			</div>
			<div className="bug-outcome__actions">{children}{status !== 'repeated' && <button className={status === 'failed' ? 'xp-primary' : 'portal-button'} onClick={() => setEditing(true)}>Corregir</button>}</div>
		</div>
		<ReportBody report={report} />
	</>
}

function useReport(userId: string, number: number) {
	const [report, setReport] = useState<BugReport | null | undefined>(undefined), [error, setError] = useState('')
	useEffect(() => {
		void portalRequest<{ report: BugReport | null }>(`bugs/reports/${userId}/${number}`).then((result) => setReport(result.report)).catch((cause) => setError(cause instanceof Error ? cause.message : 'No pude abrir el reporte.'))
	}, [userId, number])
	return { report, setReport, error }
}

/** Leo reading a student's report. It does not refresh on its own: the text must not change under him while he follows it. */
function StudentReport({ userId, number, reload }: { userId: string; number: number; reload: () => Promise<void> }) {
	const { report, setReport, error } = useReport(userId, number)
	const back = () => navigate('/bugs')
	if (report) return <Shell onBack={back} title={<ReadingTitle report={report} />} actions={<ReadingState report={report} />}><Reading report={report} onChange={(next) => { setReport(next); void reload().catch(() => {}) }} /></Shell>
	return <Shell onBack={back}>{error ? <p className="xp-error" role="alert">{error}</p> : report === null && <p className="board-empty">Este caso todavía no tiene reporte.</p>}</Shell>
}

/** Leo's own example, cases 1 to 3: the same form the students fill in, then the same reading screen. */
function Demo({ number, complaint, reload }: { number: number; complaint: string; reload: () => Promise<void> }) {
	const { report, setReport, error } = useReport('teacher', number), [editing, setEditing] = useState(false)
	const back = () => navigate('/bugs')
	const changed = (next: BugReport) => { setReport(next); setEditing(false); void reload().catch(() => {}) }
	if (report && !editing) return <Shell onBack={back} title={<ReadingTitle report={report} />} actions={<>{report.verdict && <ReadingState report={report} />}{report.verdict !== 'repeated' && <button className="portal-button" onClick={() => setEditing(true)}>Corregir</button>}</>}><Reading report={report} onChange={changed} /></Shell>
	return <Shell onBack={back}>{error ? <p className="xp-error" role="alert">{error}</p> : report !== undefined && <div className="bug-page">
		<CaseHeading number={number}><h2>Caso {number}, de ejemplo</h2></CaseHeading>
		<Complaint text={complaint} />
		<BugForm number={number} initial={report} onSent={(next) => { changed(next); toTop() }} onCancel={report ? () => setEditing(false) : undefined} />
	</div>}</Shell>
}

// Among the reports received, who needs Leo first: the ones waiting to be followed, then the ones to try again.
const ORDER: BugStatus[] = ['sent', 'failed', 'repeated']

function TeacherList({ state }: { state: BugsTeacherState }) {
	// The group with the most cases handed out is the one in class. Leo's own choice, once made, stays.
	const [group, setGroup] = useState(() => {
		let saved: string | null = null
		try { saved = localStorage.getItem(GROUP_KEY) } catch { /* No storage: start from the busiest group. */ }
		if (saved !== null && (saved === '' || state.groups.some((item) => item.id === saved))) return saved
		const cases = (id: string) => state.students.filter((student) => student.groupId === id).reduce((sum, student) => sum + student.cases.length, 0)
		return [...state.groups].sort((a, b) => cases(b.id) - cases(a.id))[0]?.id ?? ''
	})
	const choose = (next: string) => { setGroup(next); try { localStorage.setItem(GROUP_KEY, next) } catch { /* The choice lasts for this visit. */ } }
	const rows = state.students.filter((student) => (student.groupId ?? '') === group)
		.flatMap((student) => (student.cases.length ? student.cases : [null]).map((summary) => ({ student, summary })))
	const received = rows.flatMap((row) => row.summary && row.summary.status !== 'none' ? [{ student: row.student, summary: row.summary }] : [])
		.sort((a, b) => ORDER.indexOf(a.summary.status) - ORDER.indexOf(b.summary.status) || a.summary.updatedAt - b.summary.updatedAt)
	const missing = rows.filter((row) => !row.summary || row.summary.status === 'none')
	return <Shell onBack={() => navigate('/')} actions={state.groups.length > 0 && <label className="bug-group">Grupo <select value={group} onChange={(event) => choose(event.target.value)}>
		{state.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
		{state.students.some((student) => !student.groupId) && <option value="">Sin grupo</option>}
	</select></label>}>
		{/* Everything received is one section; a verdict is a state inside it, not another list. */}
		{received.length > 0 && <section className="bug-list" aria-label="Recibidos"><h2>Recibidos <span>{received.length}</span></h2>
			<div className="bug-grid" data-wide>{received.map(({ student, summary }) => <Tile key={`${student.id}/${summary.number}`} summary={summary} name={student.name} title={summary.title} queued onOpen={() => navigate(`/bugs/${summary.number}/${student.id}`)} />)}</div>
		</section>}
		{missing.length > 0 && <section className="bug-list" aria-label="Sin reporte"><h2>Sin reporte <span>{missing.length}</span></h2>
			<div className="bug-grid">{missing.map(({ student, summary }) => <Tile key={`${student.id}/${summary?.number ?? ''}`} summary={summary} name={student.name} />)}</div>
		</section>}
		{!rows.length && <p className="board-empty">Este grupo no tiene alumnos.</p>}
		<section className="bug-list" aria-label="Tus ejemplos"><h2>Tus ejemplos</h2>
			<div className="bug-grid">{state.demos.map((summary) => <Tile key={summary.number} summary={summary} name={`Ejemplo ${summary.number}`} title={summary.title} onOpen={() => navigate(`/bugs/${summary.number}`)} />)}</div>
		</section>
	</Shell>
}

/**
 * One case in Leo's list: name, title and state share one left edge. Without `summary`, the student has not opened the page yet
 * and has no case. `queued` is for the students' reports, where one without a verdict is waiting for Leo; his own examples wait for nobody.
 */
function Tile({ summary, name, title, queued, onOpen }: { summary: BugSummary | null; name: string; title?: string; queued?: boolean; onOpen?: () => void }) {
	const status = summary?.status ?? 'none'
	const stated = status === 'repeated' || status === 'failed' || (status === 'sent' && queued)
	const content = <><span className="bug-tile">{summary?.number}</span><span className="bug-cell__text"><strong>{name}</strong>{(title || !summary) && <small>{title || 'No ha entrado'}</small>}{stated && <span className="bug-cell__state"><StatusMark status={status} />{TEACHER_STATUS[status]}</span>}</span></>
	return onOpen ? <button className="bug-cell" data-status={status} onClick={onOpen}>{content}</button> : <div className="bug-cell" data-status={status}>{content}</div>
}
