import { useSync } from '@tldraw/sync'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { preload } from 'react-dom'
import {
	getDefaultCdnBaseUrl,
	Editor,
	atom,
	createUserId,
	UserRecordType,
	getUserPreferences,
	react,
	setUserPreferences,
	Tldraw,
	type TLStore,
	type TLUiAssetUrlOverrides,
	type TLUiOverrides,
	type TLUser,
} from 'tldraw'
import { getEditorSession } from '../access'
import {
	IpadToolbarProvider,
	SnapHoldButton,
	XP_CANVAS_COMPONENTS,
} from '../ipad/IpadToolbar'
import { installFollowing } from '../boards/installFollowing'
import { createMultiplayerAssetStore, MAX_ASSET_BYTES } from '../multiplayerAssetStore'
import { PencilHoverPreview } from '../pencil/PencilHoverPreview'
import { installQuickShape } from '../quickShape/installQuickShape'
import { installFingerInput } from '../ipad/installFingerInput'
import { installInputDiagnostic } from '../ipad/installInputDiagnostic'
import { IMAGE_TYPES, VIDEO_TYPES } from '../../shared/resources'
import { CANVAS_SHAPE_UTILS } from '../resources/ResourceShapeUtil'
import { IncomingImages, showIncoming } from '../resources/IncomingImages'
import { insertResource } from '../resources/insertResource'
import { restoreVideoPosters } from '../resources/restoreVideoPosters'
import { uploadLibraryFile } from '../resources/files'
import type { Board } from '../../shared/boards'
import { boardRequest } from '../boards/api'
import { requestBoard } from '../boards/openedBoard'
import { installThumbnail, thumbnailIsStale } from '../boards/installThumbnail'
import { PreviewExport } from '../boards/PreviewExport'
import { EditorCodeDialog } from '../components/EditorCodeDialog'
import { Icon } from '../components/Icon'
import { CanvasSkeleton, ResourcesSkeleton, useReveal } from '../components/Skeleton'
import { Modal } from '../components/Modal'
import { navigate } from '../navigation'
import { CANVAS_TOOLS } from '../eraser/PartialEraserTool'
import { RaiseHandButton } from '../portal/RaiseHandButton'
import { getCanvasUserPresence } from '../portal/studentPresence'
import { createWatchingPresence } from '../portal/watchingPresence'
import { useStudentDraw } from '../portal/useStudentDraw'
import { ConnectedStudents, ConnectedStudentsToggle } from '../portal/ConnectedStudents'
import { GachaponContext } from '../gachapon/GachaponContext'
import { GachaponDialog } from '../gachapon/GachaponDialog'
import { GachaponReveal } from '../gachapon/GachaponReveal'
import type { GachaponShape } from '../../shared/gachaponShape'
import { QuestionCelebrations } from '../questions/QuestionCelebrations'
import { installFarCopies } from '../resources/installFarCopies'
import { StudentToolbar } from '../questions/StudentToolbar'
import { QuestionContext } from '../questions/QuestionContext'
import { QuestionDialog } from '../questions/QuestionDialog'
import { useQuestionInteractions } from '../questions/useQuestionInteractions'
import type { QuestionShape } from '../../shared/questionShape'
import { usePortal } from '../portal/PortalProvider'
import { MailboxContext, sentKey } from '../mailbox/MailboxContext'
import { MailboxDialog } from '../mailbox/MailboxDialog'
import { LetterSheet } from '../mailbox/LetterSheet'
import type { MailboxReply, MailboxShape } from '../../shared/mailboxShape'
import { CapsuleContext } from '../capsula/CapsuleContext'
import { CapsuleDialog } from '../capsula/CapsuleDialog'
import { BetSheet } from '../capsula/BetSheet'
import { CapsuleBetsDialog } from '../capsula/CapsuleBetsDialog'
import type { CapsuleReply, CapsuleShape } from '../../shared/capsuleShape'
import { ParejasContext } from '../parejas/ParejasContext'
import { ParejasDialog } from '../parejas/ParejasDialog'
import type { ParejasShape } from '../../shared/parejasShape'
import { insertTemporizador } from '../temporizador/TemporizadorShapeUtil'
import { insertVotacion, installVotacionGuard } from '../votacion/VotacionShapeUtil'
import { VotacionContext } from '../votacion/VotacionContext'
import type { VotacionReply, VotacionShape, VoteChoice } from '../../shared/votacionShape'
import { ObsContext, useObs } from '../obs/useObs'
import { ObsChapters, ObsLiveBorder, SongCard } from '../obs/ObsChapters'
import { WatchingCanvas } from '../boards/WatchingCanvas'

const ResourceLibrary = lazy(() => import('../resources/ResourceLibrary'))
const EmojiPicker = lazy(() => import('../emojis/EmojiPicker'))

const TLDRAW_ASSET_URLS = {
	translations: {
		es: '/translations/es.json',
	},
} satisfies TLUiAssetUrlOverrides
// tldraw draws no shape until it has its handwriting font, and only asks for it once the document has arrived.
preload(`${getDefaultCdnBaseUrl()}/fonts/Shantell_Sans-Informal_Regular.woff2`, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })

function TeacherOnTheCanvas() { return <><IncomingImages /><ObsLiveBorder /><ObsChapters /></> }
const TEACHER_COMPONENTS = { ...XP_CANVAS_COMPONENTS, SharePanel: null, OnTheCanvas: TeacherOnTheCanvas }
const STUDENT_COMPONENTS = { ...XP_CANVAS_COMPONENTS, Canvas: WatchingCanvas, Toolbar: StudentToolbar, UserPresenceEditor: null, SharePanel: null }
const OWNER_COMPONENTS = { ...XP_CANVAS_COMPONENTS, UserPresenceEditor: null, SharePanel: null }

// tldraw re-renders zoom-dependent styles once per gesture only on pages with more shapes than this. A class canvas has fewer.
const CANVAS_OPTIONS = { camera: { wheelBehavior: 'zoom' as const }, debouncedZoomThreshold: 0 }
// In a personal canvas the student draws, but files go to the teacher's library, so there is no image tool.
const OWNER_OVERRIDES: TLUiOverrides = {
	tools: (_editor, tools) => Object.fromEntries(Object.entries(tools).filter(([id]) => id !== 'asset')),
}
const VIEWER_OVERRIDES: TLUiOverrides = {
	tools: (_editor, tools) => ({ hand: tools.hand, select: { ...tools.select, readonlyOk: true } }),
	actions: (_editor, actions) => Object.fromEntries(Object.entries(actions).filter(([id]) => id !== 'toggle-grid' && id !== 'select-all')),
}

const ROOM_OPTIONS = { ...CANVAS_OPTIONS, exportProvider: PreviewExport }

type AccessState = 'checking' | 'viewer' | 'editor'

export function Room({ roomId }: { roomId: string }) {
	const { mode, user } = usePortal()
	// The portal session already carries the role; the server still checks every write.
	const [access, setAccess] = useState<AccessState>(mode === 'portal' ? user?.role === 'teacher' ? 'editor' : 'viewer' : 'checking')
	const [authRequired, setAuthRequired] = useState(true)
	const [board, setBoard] = useState<Board | null>(null)
	const [error, setError] = useState('')
	// The skeleton stays in front of the room until tldraw has mounted its toolbar.
	const [mounted] = useState(() => { let resolve = () => {}; const promise = new Promise<void>((done) => { resolve = done }); return { promise, resolve } })
	const onAccessChange = useCallback((isEditor: boolean) => setAccess(isEditor ? 'editor' : 'viewer'), [])

	useEffect(() => {
		if (mode === 'portal') return
		let cancelled = false
		getEditorSession()
			.then(({ isEditor, authRequired }) => {
				if (!cancelled) { setAccess(isEditor ? 'editor' : 'viewer'); setAuthRequired(authRequired) }
			})
			.catch(() => {
				if (!cancelled) setAccess('viewer')
			})

		return () => {
			cancelled = true
		}
	}, [mode])

	useEffect(() => {
		const abort = new AbortController()
		void requestBoard(roomId, abort.signal).then(setBoard).catch((cause) => { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'No pude abrir el canvas.') })
		return () => abort.abort()
	}, [roomId])

	if (error) return <div className="board-welcome"><p role="alert">{error}</p><button className="xp-primary" onClick={() => navigate('/')}>{user?.role === 'student' ? 'Clases' : 'Mis canvases'}</button></div>
	if (access === 'checking' || !board) return <CanvasSkeleton hold={mounted.promise} />
	// A student writes only in their own canvases; the server enforces the same rule on the WebSocket.
	const role = access === 'viewer' && mode === 'portal' && board.ownerId && board.ownerId === user?.id ? 'owner' : access

	return (
		<CanvasRoom
			key={`${roomId}:${role}`}
			board={board}
			onBoardChange={setBoard}
			isEditor={role === 'editor'}
			canEdit={role !== 'viewer'}
			authRequired={authRequired}
			onAccessChange={onAccessChange}
			onMounted={mounted.resolve}
		/>
	)
}

function CanvasRoom({
	board,
	onBoardChange,
	isEditor,
	canEdit,
	authRequired,
	onAccessChange,
	onMounted,
}: {
	board: Board
	onBoardChange: (board: Board) => void
	isEditor: boolean
	canEdit: boolean
	authRequired: boolean
	onAccessChange: (isEditor: boolean) => void
	onMounted: () => void
}) {
	const roomId = board.id
	const { mode, user } = usePortal()
	const [staleThumbnail] = useState(() => thumbnailIsStale(board))
	const [editor, setEditor] = useState<Editor | null>(null)
	// The canvas stays hidden until tldraw mounts, then fades in.
	const stageReveal = useReveal(Boolean(editor)) ?? (editor ? undefined : 'pending')
	useEffect(() => { if (editor) onMounted() }, [editor, onMounted])
	const [headerTarget, setHeaderTarget] = useState<HTMLDivElement | null>(null)
	const [quickShape, setQuickShape] = useState(() => {
		try {
			return localStorage.getItem('xp-canvas-quick-shape') !== 'off'
		} catch {
			return true
		}
	})
	const [gachaponDialog, setGachaponDialog] = useState<GachaponShape | 'new' | null>(null)
	const [questionDialog, setQuestionDialog] = useState<QuestionShape | 'new' | null>(null)
	const [mailboxDialog, setMailboxDialog] = useState<MailboxShape | 'new' | null>(null)
	const [parejasDialog, setParejasDialog] = useState<ParejasShape | 'new' | null>(null)
	const [letterFor, setLetterFor] = useState<MailboxShape | null>(null)
	const [capsuleDialog, setCapsuleDialog] = useState<CapsuleShape | 'new' | null>(null)
	const [betFor, setBetFor] = useState<CapsuleShape | null>(null)
	const [betsOf, setBetsOf] = useState<CapsuleShape | null>(null)
	const [letterAuthors, setLetterAuthors] = useState<Record<string, string>>({})
	const [sentLetters, setSentLetters] = useState<Record<string, number>>({})
	const [syncConnected, setSyncConnected] = useState(false)
	const questions = useQuestionInteractions(roomId, mode === 'portal', syncConnected, user?.id)
	const draw = useStudentDraw(questions.draw, mode === 'portal')
	const [showUnlock, setShowUnlock] = useState(false)
	const [studentsSidebar, setStudentsSidebar] = useState({ expanded: true, instant: false })
	useEffect(() => {
		// Open on every shared draw before the first selection beat, including collapsed student panels.
		if (questions.draw?.id) setStudentsSidebar({ expanded: true, instant: true })
	}, [questions.draw?.id])
	const [showResources, setShowResources] = useState(false)
	const [showEmojis, setShowEmojis] = useState(false)
	const [rename, setRename] = useState<string | null>(null)
	const [renaming, setRenaming] = useState(false)
	const closeResources = useCallback(() => setShowResources(false), [])
	const closeEmojis = useCallback(() => setShowEmojis(false), [])
	const toggleResources = useCallback(() => { setShowEmojis(false); setShowResources((open) => !open) }, [])
	const toggleEmojis = useCallback(() => { setShowResources(false); setShowEmojis((open) => !open) }, [])
	const [notice, setNotice] = useState<string | null>(null)
	const obs = useObs(mode === 'portal', setNotice)
	const stageRef = useRef<HTMLElement>(null)
	const snapHeldRef = useRef(false)
	const snapContactRef = useRef(false)
	const handleSnapContactChange = useCallback((held: boolean) => {
		snapContactRef.current = held
	}, [])
	const handleSnapHeldChange = useCallback((held: boolean) => {
		snapHeldRef.current = held
	}, [])

	const assets = useMemo(() => createMultiplayerAssetStore(isEditor), [isEditor])
	const syncUri = useMemo(() => {
		return new URL(`/api/connect/${encodeURIComponent(roomId)}`, window.location.origin).toString()
	}, [roomId])
	const portalUser = useMemo(() => user ? UserRecordType.create({ id: createUserId(user.id), name: user.name, color: user.role === 'teacher' ? '#078aa3' : '#7555cc' }) : null, [user?.id, user?.name, user?.role])
	// tldraw stores the current user as a document record. The server discards that write from
	// read-only sessions and tldraw retries it immediately, so viewers keep their identity in presence only.
	const users = useMemo(() => canEdit ? portalUser ? { currentUser: atom('portal user', portalUser) } : undefined : { currentUser: atom<TLUser | null>('viewer', null) }, [canEdit, portalUser])
	const watching = mode === 'portal' && !canEdit && !questions.canAnswer
	const getUserPresence = useMemo(() => {
		const presence = watching ? createWatchingPresence() : getCanvasUserPresence
		return (store: TLStore, fallback: TLUser) => presence(store, portalUser ?? fallback)
	}, [portalUser, watching])
	const store = useSync({ uri: syncUri, assets, shapeUtils: CANVAS_SHAPE_UTILS, users, getUserPresence, onCustomMessageReceived: questions.receive })
	useEffect(() => { setSyncConnected(store.status === 'synced-remote' && store.connectionStatus === 'online') }, [store])

	useEffect(() => {
		if (!isEditor) return
		let disposed = false
		const check = async () => {
			if (document.hidden) return
			try { if (!(await getEditorSession()).isEditor && !disposed) onAccessChange(false) }
			catch { /* A network failure should not masquerade as logging out. */ }
		}
		const interval = window.setInterval(check, 60_000)
		document.addEventListener('visibilitychange', check)
		return () => { disposed = true; clearInterval(interval); document.removeEventListener('visibilitychange', check) }
	}, [isEditor, onAccessChange])


	useEffect(() => {
		try {
			localStorage.setItem('xp-canvas-quick-shape', quickShape ? 'on' : 'off')
		} catch {
			// Private browsing can disable localStorage. The toggle still works for this session.
		}
	}, [quickShape])

	useEffect(() => {
		if (!import.meta.env.DEV || !editor || !isEditor ||
			new URLSearchParams(location.search).get('input-debug') !== '1') return
		return installInputDiagnostic(editor, () => snapHeldRef.current)
	}, [editor, isEditor])

	useEffect(() => {
		if (!editor) return
		return installFarCopies(editor)
	}, [editor])

	useEffect(() => {
		if (!editor) return
		return installFingerInput(editor, () => snapContactRef.current)
	}, [editor])

	useEffect(() => {
		if (!editor || !canEdit) return
		return installThumbnail(editor, roomId, staleThumbnail)
	}, [editor, canEdit, roomId, staleThumbnail])
	useEffect(() => {
		if (!editor || !isEditor) return
		return restoreVideoPosters(editor)
	}, [editor, isEditor])
	useEffect(() => {
		if (!editor || !isEditor) return
		return installVotacionGuard(editor)
	}, [editor, isEditor])

	useEffect(() => {
		if (!editor || !isEditor || !quickShape) return
		return installQuickShape(editor, () => quickShape, () => snapHeldRef.current)
	}, [editor, isEditor, quickShape])

	useEffect(() => editor ? installFollowing(editor) : undefined, [editor])

	useEffect(() => {
		if (!editor || canEdit) return
		editor.cancel().selectNone().setCurrentTool(questions.canAnswer ? 'select' : 'hand')
		return react('student navigation tools', () => {
			const tool = editor.getCurrentToolId()
			if (tool !== 'hand' && !(questions.canAnswer && tool === 'select')) editor.setCurrentTool('hand')
		})
	}, [editor, canEdit, questions.canAnswer])

	useEffect(() => {
		if (!import.meta.env.DEV || !editor) return
		window.__xpCanvasEditor = editor
		return () => {
			if (window.__xpCanvasEditor === editor) delete window.__xpCanvasEditor
		}
	}, [editor])

	useEffect(() => {
		if (!notice) return
		const timeout = window.setTimeout(() => setNotice(null), 2600)
		return () => window.clearTimeout(timeout)
	}, [notice])

	const drawLetter = useCallback(async (shape: MailboxShape) => {
		try {
			const reply = await boardRequest<MailboxReply>(`boards/${roomId}/interactions`, 'POST', { action: 'mailbox-draw', shapeId: shape.id })
			if (reply.type === 'mailbox-draw') setLetterAuthors((current) => ({ ...current, [reply.id]: reply.name }))
		} catch (cause) { setNotice(cause instanceof Error ? cause.message : 'No pude sacar la carta.') }
	}, [roomId])
	const closeLetter = useCallback(() => setLetterFor(null), [])
	// Sortear, premiar y resolver cambian la figura desde el servidor; aquí solo se avisa si algo falla.
	const capsuleCommand = useCallback(async (command: Record<string, unknown>) => {
		try { await boardRequest<CapsuleReply>(`boards/${roomId}/interactions`, 'POST', command) }
		catch (cause) { setNotice(cause instanceof Error ? cause.message : 'No pude abrir la cápsula.') }
	}, [roomId])
	const drawBet = useCallback((shape: CapsuleShape) => capsuleCommand({ action: 'capsule-draw', shapeId: shape.id }), [capsuleCommand])
	const bonusBet = useCallback((shape: CapsuleShape, betId: string) => capsuleCommand({ action: 'capsule-bonus', shapeId: shape.id, betId }), [capsuleCommand])
	const resolveCapsule = useCallback((shape: CapsuleShape, winner: number) => capsuleCommand({ action: 'capsule-resolve', shapeId: shape.id, winner }), [capsuleCommand])
	const closeBet = useCallback(() => setBetFor(null), [])
	const { setVote } = questions
	const castVote = useCallback(async (shape: VotacionShape, choice: VoteChoice) => {
		try {
			const reply = await boardRequest<VotacionReply>(`boards/${roomId}/interactions`, 'POST', { action: 'vote', shapeId: shape.id, round: shape.props.round, choice })
			if (reply.type === 'vote') setVote(reply.vote)
		} catch (cause) { setNotice(cause instanceof Error ? cause.message : 'No pude guardar tu voto.') }
	}, [roomId, setVote])
	const revealVote = useCallback(async (shape: VotacionShape) => {
		try { await boardRequest<VotacionReply>(`boards/${roomId}/interactions`, 'POST', { action: 'vote-reveal', shapeId: shape.id }) }
		catch (cause) { setNotice(cause instanceof Error ? cause.message : 'No pude revelar la votación.') }
	}, [roomId])
	const closeBets = useCallback(() => setBetsOf(null), [])

	function followLeo() {
		if (!editor) return
		const leo = editor
			.getCollaborators()
			.find((collaborator) => mode === 'portal' ? collaborator.userId === createUserId('teacher') : collaborator.userName.trim().toLocaleLowerCase() === 'leo')
		if (!leo) {
			setNotice('Leo no está conectado')
			return
		}
		editor.startFollowingUser(leo.userId)
		setNotice('Siguiendo a Leo')
	}

	const handleMount = useCallback((nextEditor: Editor) => {
		const preferences = getUserPreferences()
		const name = user?.name ?? (isEditor && authRequired ? 'Leo' : preferences.name?.trim() || 'Visitante')
		if (preferences.name !== name || preferences.locale !== 'es' || preferences.inputMode !== 'mouse' || user && preferences.id !== user.id) {
			setUserPreferences({ ...preferences, ...(user ? { id: user.id } : {}), name, locale: 'es', inputMode: 'mouse' })
		}
		setEditor(nextEditor)
		if (!canEdit) {
			nextEditor.updateInstanceState({ isReadonly: true, isGridMode: false })
			nextEditor.setCurrentTool('hand')
			return
		}
		if (!isEditor) {
			nextEditor.registerExternalContentHandler('files', async () => { setNotice('En tus canvases no se pueden subir archivos.') })
			return
		}
		nextEditor.registerExternalContentHandler('files', async ({ files, point }) => {
			if (files.length > 20) { setNotice('Sube hasta 20 archivos a la vez.'); return }
			const center = point ?? nextEditor.getViewportPageBounds().center
			const arriving = files.map((file, index) => {
				const point = { x: center.x + index * 24, y: center.y + index * 24 }
				return { file, point, preview: showIncoming(nextEditor, file, point) }
			})
			for (const { file, point, preview } of arriving) {
				setNotice(`Guardando ${file.name}…`)
				try {
					const resource = await uploadLibraryFile(file)
					if (nextEditor.isDisposed) { for (const { preview } of arriving) preview.remove(); return }
					preview.landed(insertResource(nextEditor, resource, point))
					setNotice('Archivo añadido al lienzo y a Recursos')
				} catch (cause) {
					preview.remove()
					setNotice(cause instanceof Error ? cause.message : 'No pude guardar el archivo.')
				}
			}
		})
	}, [isEditor, canEdit, authRequired, user?.id, user?.name])

	if (mode === 'portal' && store.status === 'error') return <div className="board-welcome"><h1>No pude abrir este canvas</h1><p>Tu sesión o tus permisos pueden haber cambiado.</p><button className="xp-primary" onClick={() => navigate('/')}>Mis clases</button></div>

	return (
		<GachaponContext.Provider value={{ userId: user?.id, isTeacher: isEditor, canUse: questions.canAnswer, pending: questions.pending, results: questions.gachaResults, spin: questions.spinGachapon, edit: setGachaponDialog }}>
		<QuestionContext.Provider value={{ feedback: questions.feedback, isTeacher: isEditor, canAnswer: questions.canAnswer, pending: questions.pending, answer: questions.answer, edit: setQuestionDialog }}>
		<MailboxContext.Provider value={{ isTeacher: isEditor, enabled: mode === 'portal' && syncConnected, authors: letterAuthors, sent: sentLetters, write: setLetterFor, draw: drawLetter, edit: setMailboxDialog }}>
		<CapsuleContext.Provider value={{ isTeacher: isEditor, enabled: mode === 'portal' && syncConnected, mine: questions.capsuleBets, bet: setBetFor, draw: drawBet, bonus: bonusBet, resolve: resolveCapsule, list: setBetsOf, edit: setCapsuleDialog }}>
		<ParejasContext.Provider value={{ isTeacher: isEditor, edit: setParejasDialog }}>
		<VotacionContext.Provider value={{ isTeacher: isEditor, enabled: mode === 'portal' && syncConnected, mine: questions.votes, vote: castVote, reveal: revealVote }}>
		<ObsContext.Provider value={mode === 'portal' ? obs : null}>
		<div className="canvas-room" data-stage-reveal={stageReveal}>
			<header className="canvas-header">
				<div className="canvas-identity"><button className="xp-icon-button" aria-label={user?.role !== 'student' ? 'Mis canvases' : board.ownerId ? 'Mis canvas' : 'Clases'} onClick={() => navigate(!board.ownerId ? '/' : user?.role === 'teacher' ? `/alumnos/${board.ownerId}` : '/?view=mine')}><Icon name="back" /></button><button className="canvas-board-title" disabled={!isEditor} onClick={() => setRename(board.name)}>{board.name}</button>{board.trashedAt && <span className="canvas-trashed">En la papelera</span>}<div ref={setHeaderTarget} className="canvas-header-settings" /></div>

				<SongCard />
				<nav className="canvas-actions" aria-label="Acciones del canvas">
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question" disabled={!editor} onClick={() => setGachaponDialog('new')}>Gachapon</button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question" disabled={!editor} onClick={() => setQuestionDialog('new')}>Pregunta</button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question" disabled={!editor} onClick={() => setMailboxDialog('new')}>Buzón</button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question" disabled={!editor} onClick={() => setCapsuleDialog('new')}>Cápsula</button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question" disabled={!editor} onClick={() => setParejasDialog('new')}>Parejas</button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question header-compact" aria-label="Temporizador" title="Temporizador" disabled={!editor} onClick={() => editor && insertTemporizador(editor)}><Icon name="timer" size={20} /><span>Temporizador</span></button>}
					{isEditor && mode === 'portal' && !board.ownerId && <button type="button" className="header-question header-compact" aria-label="Votación" title="Votación" disabled={!editor} onClick={() => editor && insertVotacion(editor)}><Icon name="vote" size={20} /><span>Votación</span></button>}
					{isEditor && <><button type="button" className="header-resources" aria-expanded={showResources} disabled={!editor} onClick={toggleResources}>Recursos</button><button type="button" className="header-emojis" aria-expanded={showEmojis} disabled={!editor} onClick={toggleEmojis} aria-label="Emojis"><Icon name="smile" size={20} /></button></>}
					{isEditor && (
						<>
							<label
								className="quick-shape-toggle header-quick-shape"
								title="Convierte un trazo sostenido en una figura"
							>
								<input
									type="checkbox"
									checked={quickShape}
									onChange={(event) => setQuickShape(event.target.checked)}
								/>
								<span>QuickShape</span>
							</label>
							<SnapHoldButton
								editor={editor}
								disabled={!quickShape}
								onHeldChange={handleSnapHeldChange}
							onContactChange={handleSnapContactChange}
							/>
						</>
					)}
					{!isEditor && <button
						type="button"
						className="canvas-action--secondary"
						onClick={followLeo}
						disabled={!editor}
					>
						Seguir a Leo
					</button>}
					{authRequired && !isEditor && mode !== 'portal' && (
						<button type="button" className="primary-action" onClick={() => setShowUnlock(true)}>
							Editar
						</button>
					)}
					{mode === 'portal' && user?.role === 'student' && <RaiseHandButton editor={editor} />}
					{mode === 'portal' && <ConnectedStudentsToggle
						user={user}
						editor={editor}
						expanded={studentsSidebar.expanded}
						onToggle={(instant) => setStudentsSidebar((current) => ({ expanded: !current.expanded, instant }))}
					/>}
				</nav>
			</header>

			<div className="canvas-workspace">
				<main ref={stageRef} className="canvas-stage">
					<IpadToolbarProvider
						value={{
							isEditor: canEdit,
							teacherTools: isEditor,
							headerTarget,
							quickShape,
							onQuickShapeChange: setQuickShape,
							onSnapHeldChange: handleSnapHeldChange,
							onSnapContactChange: handleSnapContactChange,
							onResourcesToggle: toggleResources,
							resourcesOpen: showResources,
							onEmojisToggle: toggleEmojis,
							emojisOpen: showEmojis,
						}}
					>
						<Tldraw
							store={store}
							assetUrls={TLDRAW_ASSET_URLS}
							components={mode === 'portal' ? (isEditor ? TEACHER_COMPONENTS : canEdit ? OWNER_COMPONENTS : STUDENT_COMPONENTS) : XP_CANVAS_COMPONENTS}
							options={ROOM_OPTIONS}
							overrides={isEditor ? undefined : canEdit ? OWNER_OVERRIDES : VIEWER_OVERRIDES}
							initialState={canEdit ? 'select' : 'hand'}
							shapeUtils={CANVAS_SHAPE_UTILS}
							tools={CANVAS_TOOLS}
							licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY || undefined}
							locale="es"
							maxAssetSize={MAX_ASSET_BYTES}
							acceptedImageMimeTypes={IMAGE_TYPES}
							acceptedVideoMimeTypes={VIDEO_TYPES}
							onMount={handleMount}
						/>
					</IpadToolbarProvider>
					<PencilHoverPreview stageRef={stageRef} />
					{isEditor && editor && showResources && <Suspense fallback={<ResourcesSkeleton />}>
						<ResourceLibrary editor={editor} onClose={closeResources} />
					</Suspense>}
					{isEditor && editor && showEmojis && <Suspense fallback={null}><EmojiPicker editor={editor} onClose={closeEmojis} /></Suspense>}
				</main>
				{mode === 'portal' && <ConnectedStudents roomId={roomId} user={user} draw={draw} onDraw={questions.drawStudent} editor={editor} {...studentsSidebar} allowedUserIds={questions.allowedUserIds} permissionPending={questions.pending} onPermission={questions.permission} />}
			</div>

			{showUnlock && mode !== 'portal' && (
				<EditorCodeDialog
					onClose={() => setShowUnlock(false)}
					onUnlock={() => {
						setShowUnlock(false)
						onAccessChange(true)
					}}
				/>
			)}
			{questions.gachaResults.map((result) => <GachaponReveal key={result.id} result={result} />)}
			{gachaponDialog && editor && <GachaponDialog editor={editor} roomId={roomId} shape={gachaponDialog === 'new' ? null : gachaponDialog} onClose={() => setGachaponDialog(null)} />}
			<QuestionCelebrations feedback={questions.feedback} />
			{questions.error && <div className="canvas-notice" role="alert">{questions.error}</div>}
			{questionDialog && editor && <QuestionDialog editor={editor} shape={questionDialog === 'new' ? null : questionDialog} onClose={() => setQuestionDialog(null)} />}
			{mailboxDialog && editor && <MailboxDialog editor={editor} shape={mailboxDialog === 'new' ? null : mailboxDialog} onClose={() => setMailboxDialog(null)} />}
			{capsuleDialog && editor && <CapsuleDialog editor={editor} shape={capsuleDialog === 'new' ? null : capsuleDialog} onClose={() => setCapsuleDialog(null)} />}
			{betFor && editor && <BetSheet editor={editor} roomId={roomId} shape={betFor} current={questions.capsuleBets[betFor.id]?.revision === betFor.props.revision ? questions.capsuleBets[betFor.id] : undefined} onPlaced={questions.setCapsuleBet} onClose={closeBet} />}
			{betsOf && <CapsuleBetsDialog roomId={roomId} shape={betsOf} onClose={closeBets} />}
			{parejasDialog && editor && <ParejasDialog editor={editor} roomId={roomId} shape={parejasDialog === 'new' ? null : parejasDialog} onClose={() => setParejasDialog(null)} />}
			{letterFor && editor && <LetterSheet editor={editor} roomId={roomId} shape={letterFor} name={user?.name ?? 'Leo'} isTeacher={isEditor} onClose={closeLetter}
				onSent={() => setSentLetters((current) => ({ ...current, [sentKey(letterFor)]: (current[sentKey(letterFor)] ?? 0) + 1 }))} />}
			{notice && <div className="canvas-notice">{notice}</div>}
			{rename !== null && <Modal title="Renombrar canvas" onClose={() => { if (!renaming) setRename(null) }}><form className="xp-form" onSubmit={(event) => {
				event.preventDefault(); if (!rename.trim() || renaming) return
				setRenaming(true)
				void boardRequest<Board>(`boards/${roomId}`, 'PATCH', { name: rename }).then((updated) => { onBoardChange(updated); setRename(null) }).catch((cause) => setNotice(cause instanceof Error ? cause.message : 'No pude renombrar el canvas.')).finally(() => setRenaming(false))
			}}><label>Nombre<input value={rename} onChange={(event) => setRename(event.target.value)} autoFocus maxLength={120} onFocus={(event) => event.target.select()} /></label><div className="xp-dialog-actions"><button type="button" onClick={() => setRename(null)} disabled={renaming}>Cancelar</button><button className="xp-primary" disabled={renaming || !rename.trim()}>Guardar</button></div></form></Modal>}
		</div>
		</ObsContext.Provider>
		</VotacionContext.Provider>
		</ParejasContext.Provider>
		</CapsuleContext.Provider>
		</MailboxContext.Provider>
		</QuestionContext.Provider>
		</GachaponContext.Provider>
	)
}
