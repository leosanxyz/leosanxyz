import { lazy, Suspense, useEffect } from 'react'
import { usePathname, navigate } from './navigation'
import { openedBoardId, requestEarly } from './boards/openedBoard'
import BoardManager from './pages/BoardManager'
import { PortalProvider, usePortal } from './portal/PortalProvider'
import { StudentBoards } from './portal/StudentBoards'
import { PassGate, ReplayOnboarding } from './portal/pass/PassGate'
import { RouteSkeleton, SkeletonProvider } from './components/Skeleton'

const DemoOnboarding = import.meta.env.DEV ? lazy(() => import('./portal/pass/Onboarding').then((m) => ({ default: m.DemoOnboarding }))) : null
const ReviewOnboarding = import.meta.env.DEV ? lazy(() => import('./portal/pass/ReviewOnboarding')) : null

const loadRoom = () => import('./pages/Room').then((module) => ({ default: module.Room }))
const loadStudents = () => import('./portal/Students')
const loadProfile = () => import('./portal/Profile')
const loadShop = () => import('./shop/Shop')
const Bugs = lazy(() => import('./bugs/Bugs'))
const Examen = lazy(() => import('./examen/Examen'))
const Authorize = lazy(() => import('./portal/Authorize'))
const StudentCanvases = lazy(() => import('./portal/StudentCanvases'))
const Room = lazy(loadRoom)
const Students = lazy(loadStudents)
const Profile = lazy(loadProfile)
const Shop = lazy(loadShop)

const opened = openedBoardId(location.pathname)
if (opened) { requestEarly(opened); void loadRoom().catch(() => {}) }

export function App() {
	return <SkeletonProvider><Pages /></SkeletonProvider>
}

function Pages() {
	const path = usePathname()
	if (path === '/bienvenida/demo' && DemoOnboarding) return <Suspense fallback={<div>Preparando el pase…</div>}><DemoOnboarding /></Suspense>
	// One boundary for every section: once a page is on screen, moving to another keeps it there until the next is ready.
	return <PortalProvider><PassGate><Suspense fallback={<RouteSkeleton />}><Routes /></Suspense></PassGate></PortalProvider>
}

function Routes() {
	const path = usePathname()
	const { mode, user } = usePortal()
	// Fetch the other sections' code in the background, so moving to them is immediate.
	useEffect(() => {
		const timer = window.setTimeout(() => { for (const load of [loadRoom, loadProfile, loadShop, loadStudents]) void load().catch(() => {}) }, 1000)
		return () => clearTimeout(timer)
	}, [])
	if (path === '/bienvenida/revision' && user?.role === 'teacher' && ReviewOnboarding) return <Suspense fallback={<div>Preparando las bienvenidas…</div>}><ReviewOnboarding /></Suspense>
	if (path === '/autorizar' && mode === 'portal') return <Authorize />
	if (path === '/perfil' && mode === 'portal') return <Profile />
	if (path === '/mi-pase' && mode === 'portal' && user?.role === 'student') return <Profile initiallyEditing />
	if (path === '/tienda' && mode === 'portal' && user) return <Shop />
	if ((path === '/bugs' || path.startsWith('/bugs/')) && mode === 'portal' && user) return <Bugs path={path} />
	if ((path === '/examen' || path.startsWith('/examen/')) && mode === 'portal' && user) return <Examen path={path} />
	if (path === '/bienvenida' && mode === 'portal' && user?.role === 'student') return <ReplayOnboarding />
	if (path === '/') return mode === 'portal' && user?.role === 'student' ? <StudentBoards /> : <BoardManager />
	if (path === '/alumnos' && mode === 'portal' && user?.role === 'teacher') return <Students />
	const student = /^\/alumnos\/([a-f0-9-]{36})\/?$/.exec(path)
	if (student && mode === 'portal' && user?.role === 'teacher') return <StudentCanvases key={student[1]} studentId={student[1]} />
	const board = openedBoardId(path)
	if (!board) return <div className="board-welcome"><h1>Este canvas no existe</h1><button className="xp-primary" onClick={() => navigate('/')}>{user?.role === 'student' ? 'Clases' : 'Mis canvases'}</button></div>
	return <Room key={board} roomId={board} />
}
