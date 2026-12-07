import { useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import {
	EXAM_IMAGE_BYTES, EXAM_IMAGE_TYPES, EXAM_VIDEO_BYTES, EXAM_VIDEO_TYPES,
	examFileProblem, slotLimit, type ExamFile, type ExamFileSlot,
} from '../../shared/examen'
import { Icon } from '../components/Icon'
import { portalRequest } from '../portal/api'

export const examFileUrl = (file: ExamFile) => `/api/portal/examen/files/${file.id}`
const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))

let uploadSeq = 0

function uploadExamFile(file: File, slot: ExamFileSlot, onProgress: (fraction: number) => void) {
	return new Promise<ExamFile>((resolve, reject) => {
		const request = new XMLHttpRequest()
		request.open('POST', '/api/portal/examen/files')
		request.setRequestHeader('content-type', file.type)
		request.setRequestHeader('x-file-name', encodeURIComponent(file.name))
		request.setRequestHeader('x-exam-slot', slot)
		request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total) }
		request.onerror = () => reject(new Error('No pude subir el archivo. Revisa tu conexión e inténtalo de nuevo.'))
		request.onload = () => {
			let data: ExamFile & { error?: string }
			try { data = JSON.parse(request.responseText) } catch { data = { error: '' } as ExamFile & { error?: string } }
			if (request.status === 201) resolve(data); else reject(new Error(data.error || 'No pude subir el archivo.'))
		}
		request.send(file)
	})
}

export interface MediaUploaderProps {
	id: string
	slot: ExamFileSlot
	label: string
	hint: string
	files: ExamFile[]
	onChange: (next: ExamFile[]) => void
	onBusyChange?: (busy: boolean) => void
	invalid?: boolean
	errorId?: string
	errorMessage?: string
}

export function MediaUploader({ id, slot, label, hint, files, onChange, onBusyChange, invalid, errorId, errorMessage }: MediaUploaderProps) {
	const [uploads, setUploads] = useState<{ key: number; name: string; progress: number }[]>([])
	const [fileError, setFileError] = useState('')
	const picker = useRef<HTMLInputElement>(null)
	const latest = useRef(files)
	latest.current = files
	const activeCount = useRef(0)
	const imagesOnly = slot === 'firstPrompt'
	const max = slotLimit(slot)
	const accept = (imagesOnly ? EXAM_IMAGE_TYPES : [...EXAM_IMAGE_TYPES, ...EXAM_VIDEO_TYPES]).join(',')

	const updateList = (next: ExamFile[]) => { latest.current = next; onChange(next) }

	async function addFiles(incoming: File[]) {
		setFileError('')
		for (const file of incoming) {
			const refusal = examFileProblem(file, slot, latest.current)
			if (refusal) { setFileError(refusal); continue }
			const key = ++uploadSeq
			activeCount.current++
			onBusyChange?.(true)
			setUploads((all) => [...all, { key, name: file.name, progress: 0 }])
			try {
				const saved = await uploadExamFile(file, slot, (progress) => setUploads((all) => all.map((item) => item.key === key ? { ...item, progress } : item)))
				updateList([...latest.current, saved])
			} catch (cause) {
				setFileError(cause instanceof Error ? cause.message : 'No pude subir el archivo.')
			} finally {
				activeCount.current = Math.max(0, activeCount.current - 1)
				if (activeCount.current === 0) onBusyChange?.(false)
				setUploads((all) => all.filter((item) => item.key !== key))
			}
		}
	}

	function removeFile(file: ExamFile) {
		updateList(latest.current.filter((item) => item.id !== file.id))
		void portalRequest(`examen/files/${file.id}`, 'DELETE').catch(() => {})
	}

	return <fieldset className="exam-uploader" onPaste={(event) => {
		const pasted = [...event.clipboardData.files]
		if (pasted.length) { event.preventDefault(); event.stopPropagation(); void addFiles(pasted) }
	}}>
		<legend>{label}<small>{hint}</small></legend>
		<div className="exam-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void addFiles([...event.dataTransfer.files]) }}>
			{files.map((file, index) => <figure key={file.id} data-kind={file.kind}>
				{file.kind === 'image' ? <img src={examFileUrl(file)} alt={`${label} ${index + 1}`} /> : <video src={examFileUrl(file)} preload="metadata" muted />}
				<button type="button" className="xp-icon-button" aria-label={`Quitar ${file.name}`} title="Quitar" onClick={() => removeFile(file)}><Icon name="close" size={16} /></button>
			</figure>)}
			{uploads.map((upload) => <figure key={upload.key} className="exam-uploading" role="status" aria-label={`Subiendo ${upload.name}`}>
				<progress value={upload.progress} /><span>{Math.round(upload.progress * 100)}%</span>
			</figure>)}
			{files.length + uploads.length < max && <button type="button" id={id} className="exam-pick" onClick={() => picker.current?.click()}
				aria-invalid={invalid || undefined} aria-describedby={errorMessage ? errorId : undefined}>
				<Icon name="plus" /><span>{imagesOnly ? 'Subir captura' : 'Subir captura o clip'}</span>
			</button>}
			<input ref={picker} type="file" hidden multiple accept={accept} onChange={(event) => { void addFiles([...event.target.files ?? []]); event.target.value = '' }} />
		</div>
		<p className="exam-limits">{imagesOnly
			? `De 1 a ${max} capturas (PNG, JPG, WebP o GIF) de hasta ${megabytes(EXAM_IMAGE_BYTES)} MB. Puedes pegarlas aquí con Ctrl+V.`
			: `De 1 a ${max} archivos: captura (PNG, JPG, WebP o GIF, hasta ${megabytes(EXAM_IMAGE_BYTES)} MB) o clip corto (MP4, WebM o MOV, hasta ${megabytes(EXAM_VIDEO_BYTES)} MB).`}</p>
		{fileError && <p className="xp-error" role="alert">{fileError}</p>}
		{errorMessage && <p className="xp-error" id={errorId}>{errorMessage}</p>}
	</fieldset>
}

export interface LightboxItem { file: ExamFile; caption: string }

export function MediaLightbox({ items, index, onClose, onChange }: { items: LightboxItem[]; index: number | null; onClose: () => void; onChange: (next: number) => void }) {
	const turn = (by: number) => { if (index !== null && items.length > 0) onChange((index + by + items.length) % items.length) }
	const current = index !== null ? items[index] : null
	return <Dialog.Root open={current !== null} onOpenChange={(open) => { if (!open) onClose() }}>
		<Dialog.Portal>
			<Dialog.Overlay className="exam-zoom-scrim" />
			<Dialog.Content className="exam-zoom" aria-describedby={undefined} onClick={onClose}
				onKeyDown={(event) => { if (event.key === 'ArrowRight') turn(1); else if (event.key === 'ArrowLeft') turn(-1) }}>
				<Dialog.Title className="xp-sr-only">{current?.caption ?? 'Captura en grande'}</Dialog.Title>
				{current && <img src={examFileUrl(current.file)} alt={current.caption} />}
				<Dialog.Close className="xp-icon-button exam-zoom__close" aria-label="Cerrar"><Icon name="close" /></Dialog.Close>
				{current && <div className="exam-zoom__bar" onClick={(event) => event.stopPropagation()}>
					<span className="exam-zoom__caption">{current.caption}</span>
					{items.length > 1 && <div className="exam-zoom__turn">
						<button type="button" className="xp-icon-button" aria-label="Captura anterior" onClick={() => turn(-1)}><Icon name="back" /></button>
						<span>{(index ?? 0) + 1} de {items.length}</span>
						<button type="button" className="xp-icon-button" aria-label="Captura siguiente" onClick={() => turn(1)}><Icon name="chevron" /></button>
					</div>}
				</div>}
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
}

export function MediaGallery({ files, label, onZoom }: { files: ExamFile[]; label: string; onZoom: (file: ExamFile) => void }) {
	const images = files.filter((file) => file.kind === 'image')
	const videos = files.filter((file) => file.kind === 'video')
	return <div className="exam-media-stack">
		{images.length > 0 && <div className="exam-shots" data-count={images.length}>
			{images.map((file, idx) => <button type="button" key={file.id} className="exam-shot" onClick={() => onZoom(file)} aria-label={`Ver ${label} ${idx + 1} en grande`}>
				<img src={examFileUrl(file)} alt={`${label} ${idx + 1}`} />
			</button>)}
		</div>}
		{videos.map((file) => <video key={file.id} className="exam-video" src={examFileUrl(file)} controls playsInline preload="metadata" />)}
	</div>
}

export function BeforeAfterCompare({ before, after, large = false, onZoom }: { before: ExamFile[]; after: ExamFile[] | null; large?: boolean; onZoom: (file: ExamFile) => void }) {
	return <div className="exam-compare" data-large={large || undefined} data-testid={large ? 'exam-blind-compare' : 'exam-compare'}>
		<section className="exam-compare__side">
			<div className="exam-compare__head"><h3>Antes</h3><span>Sin cambios</span></div>
			{before.length > 0 ? <MediaGallery files={before} label="Antes" onZoom={onZoom} /> : <p className="exam-compare__empty">Sin archivo de Antes.</p>}
		</section>
		<section className="exam-compare__side">
			<div className="exam-compare__head"><h3>Después</h3><span>Con la mejora</span></div>
			{after && after.length > 0 ? <MediaGallery files={after} label="Después" onZoom={onZoom} /> : <p className="exam-compare__empty">Todavía no sube su Después.</p>}
		</section>
	</div>
}
