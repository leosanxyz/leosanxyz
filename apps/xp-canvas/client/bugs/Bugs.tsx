import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { DEMO_CASES, bugStatus, type BugCase, type BugReport, type BugStatus, type BugSummary, type BugsState, type BugsStudentState, type BugsTeacherState } from '../../shared/bugs'
import { LibraryShell } from '../boards/LibraryShell'
import { useBoardLibrary } from '../boards/useBoardLibrary'
import { boardViewPath } from '../boards/useBoardView'
import { navigate } from '../navigation'
import { portalRequest } from '../portal/api'
import { BugForm } from './BugForm'
import { Reading, ReportBody, STUDENT_STATUS, StatusMark, TEACHER_STATUS } from './BugReport'
import './bugs.css'

const REFRESH_MS = 10_000
const GROUP_KEY = 'xp-bugs-group'
/** The shell's main column is what scrolls, not the window. */
const toTop = () => document.querySelector('.board-main')?.scrollTo(0, 0)

function Shell({ children, actions, onBack }: { children: ReactNode; actions?: ReactNode; onBack: () => void }) {
	const { library } = useBoardLibrary()
	return <LibraryShell title="Caza de bugs" view="bugs" folders={library?.folders ?? []} onViewChange={(view) => navigate(boardViewPath(view))} onBack={onBack} actions={actions} testId="bugs">{children}</LibraryShell>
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
	if (number && DEMO_CASES.includes(number)) return <Demo key={number} number={number} reload={load} />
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
			<strong><StatusMark status={status} />{STUDENT_STATUS[status]}</strong>
			{report.note && <p>{report.note}</p>}
		</div>
		<ReportBody report={report} />
		<div className="bug-form__actions">{children}{status !== 'repeated' && <button className="xp-primary" onClick={() => setEditing(true)}>Corregir</button>}</div>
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
	if (report) return <Reading report={report} onBack={back} onChange={(next) => { setReport(next); void reload().catch(() => {}) }} />
	return <Shell onBack={back}>{error ? <p className="xp-error" role="alert">{error}</p> : report === null && <p className="board-empty">Este caso todavía no tiene reporte.</p>}</Shell>
}

/** Leo's own example, cases 1 to 3: the same form the students fill in, then the same reading screen. */
function Demo({ number, reload }: { number: number; reload: () => Promise<void> }) {
	const { report, setReport, error } = useReport('teacher', number), [editing, setEditing] = useState(false)
	const back = () => navigate('/bugs')
	const changed = (next: BugReport) => { setReport(next); setEditing(false); void reload().catch(() => {}) }
	if (report && !editing) return <Reading report={report} onBack={back} onEdit={report.verdict === 'repeated' ? undefined : () => setEditing(true)} onChange={changed} />
	return <Shell onBack={back}>{error ? <p className="xp-error" role="alert">{error}</p> : report !== undefined && <div className="bug-page">
		<CaseHeading number={number}><h2>Caso {number}, de ejemplo</h2></CaseHeading>
		<BugForm number={number} initial={report} onSent={changed} onCancel={report ? () => setEditing(false) : undefined} />
	</div>}</Shell>
}

// Who needs Leo first: reports waiting to be followed, then the ones to try again.
const ORDER: BugStatus[] = ['sent', 'failed', 'repeated', 'none']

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
	const reports = rows.filter((row) => row.summary && row.summary.status !== 'none').length
	return <Shell onBack={() => navigate('/')} actions={state.groups.length > 0 && <label className="bug-group">Grupo <select value={group} onChange={(event) => choose(event.target.value)}>
		{state.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
		{state.students.some((student) => !student.groupId) && <option value="">Sin grupo</option>}
	</select></label>}>
		<section className="bug-list" aria-label="Tus ejemplos"><h2>Tus ejemplos</h2>
			<div className="bug-grid">{state.demos.map((summary) => <Tile key={summary.number} summary={summary} name={`Ejemplo ${summary.number}`} title={summary.title} onOpen={() => navigate(`/bugs/${summary.number}`)} />)}</div>
		</section>
		{ORDER.map((status) => {
			const cells = rows.filter((row) => (row.summary?.status ?? 'none') === status).sort((a, b) => (a.summary?.updatedAt ?? 0) - (b.summary?.updatedAt ?? 0))
			if (!cells.length) return null
			return <section className="bug-list" key={status} aria-label={TEACHER_STATUS[status]}><h2><StatusMark status={status} />{TEACHER_STATUS[status]} <span>{cells.length}</span></h2>
				<div className="bug-grid">{cells.map(({ student, summary }) => <Tile key={`${student.id}/${summary?.number ?? ''}`} summary={summary} name={student.name} title={summary?.title}
					onOpen={summary && summary.status !== 'none' ? () => navigate(`/bugs/${summary.number}/${student.id}`) : undefined} />)}</div>
			</section>
		})}
		{!rows.length && <p className="board-empty">Este grupo no tiene alumnos.</p>}
		{rows.length > 0 && <p className="bug-count" role="status">{reports} de {rows.length} {rows.length === 1 ? 'reporte' : 'reportes'}</p>}
	</Shell>
}

/** One case in Leo's list. Without `summary`, the student has not opened the page yet and has no case. */
function Tile({ summary, name, title, onOpen }: { summary: BugSummary | null; name: string; title?: string; onOpen?: () => void }) {
	const status = summary?.status ?? 'none'
	const content = <><span className="bug-tile">{summary?.number ?? '·'}</span><span className="bug-cell__text"><strong>{name}</strong><small>{title || (summary ? TEACHER_STATUS[status] : 'No ha entrado')}</small></span><StatusMark status={status} /></>
	return onOpen ? <button className="bug-cell" data-status={status} onClick={onOpen}>{content}</button> : <div className="bug-cell" data-status={status}>{content}</div>
}
