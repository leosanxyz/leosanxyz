import { TRACK_LABELS, type ExamFile, type ExamRecord } from '../../shared/examen'
import { examFileUrl } from './ExamMedia'
import { formatHour } from './ExamView'

const latin = (text: string) => text.replace(/[^\n\x20-\x7e\xa0-\xff‘’“”–—…•€]/g, '').trim()
const slug = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'alumno'

async function asJpeg(file: ExamFile) {
	// The page already shows these captures, and it reuses an image it holds; `fetch` would download it again.
	const image = new Image()
	image.src = examFileUrl(file)
	await image.decode()
	const scale = Math.min(1, 1600 / image.naturalWidth), canvas = document.createElement('canvas')
	canvas.width = Math.round(image.naturalWidth * scale)
	canvas.height = Math.round(image.naturalHeight * scale)
	const context = canvas.getContext('2d')!
	context.fillStyle = '#fff'
	context.fillRect(0, 0, canvas.width, canvas.height)
	context.drawImage(image, 0, 0, canvas.width, canvas.height)
	return { data: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height }
}

/** Builds the student's final exam as a Letter PDF with embedded JPEG captures. Lazy-loads jsPDF on click. */
export async function downloadExamPdf(exam: ExamRecord) {
	const allImages = [
		...exam.ficha.before.filter((f) => f.kind === 'image'),
		...(exam.entrega?.firstPrompt.filter((f) => f.kind === 'image') ?? []),
		...(exam.entrega?.after.filter((f) => f.kind === 'image') ?? []),
	]
	const [{ jsPDF }, entries] = await Promise.all([
		import('jspdf'),
		Promise.all(allImages.map(async (file) => [file.id, await asJpeg(file).catch(() => null)] as const)),
	])
	const rendered = new Map(entries)

	const doc = new jsPDF({ unit: 'pt', format: 'letter' })
	const page = { width: doc.internal.pageSize.getWidth(), height: doc.internal.pageSize.getHeight() }
	const margin = 52, width = page.width - margin * 2
	let y = margin
	const room = (needed: number) => { if (y + needed > page.height - margin) { doc.addPage(); y = margin } }
	const write = (text: string, size: number, { bold = false, color = 20, gap = 0, indent = 0 } = {}) => {
		doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color)
		const lineHeight = size * 1.35
		for (const line of doc.splitTextToSize(latin(text), width - indent) as string[]) {
			room(lineHeight)
			doc.text(line, margin + indent, y + size)
			y += lineHeight
		}
		y += gap
	}
	const section = (label: string, text: string) => {
		if (!text.trim()) return
		room(36)
		write(label.toUpperCase(), 8.5, { bold: true, color: 110, gap: 3 })
		write(text, 11, { gap: 14 })
	}
	const listSection = (label: string, items: string[], labels?: string[]) => {
		const valid = items.map((text, index) => ({ text: text.trim(), tag: labels?.[index] ?? `${index + 1}.` })).filter((item) => item.text)
		if (!valid.length) return
		room(36)
		write(label.toUpperCase(), 8.5, { bold: true, color: 110, gap: 4 })
		for (const item of valid) {
			room(16)
			doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(100).text(item.tag, margin, y + 11)
			write(item.text, 11, { indent: 20, gap: 3 })
		}
		y += 10
	}
	const fit = (img: { width: number; height: number }) => Math.min(width / img.width, (page.height - margin * 2) * 0.5 / img.height)
	const mediaSection = (label: string, files: ExamFile[]) => {
		if (!files.length) return
		const images = files.filter((f) => f.kind === 'image')
		const videos = files.filter((f) => f.kind === 'video')
		const firstImg = images[0] ? rendered.get(images[0].id) : null
		room(24 + (firstImg ? firstImg.height * fit(firstImg) : 0))
		write(label.toUpperCase(), 8.5, { bold: true, color: 110, gap: 6 })
		for (const file of images) {
			const img = rendered.get(file.id)
			if (!img) { write(`Captura no incluida: ${file.name}`, 10, { color: 120, gap: 8 }); continue }
			const scale = fit(img), w = img.width * scale, h = img.height * scale
			room(h + 8)
			doc.addImage(img.data, 'JPEG', margin, y, w, h)
			doc.setDrawColor(220).rect(margin, y, w, h)
			y += h + 12
		}
		for (const video of videos) write(`Clip adjunto: ${video.name} (disponible en XP Canvas).`, 10.5, { color: 90, gap: 4 })
		y += 6
	}

	write(`EXAMEN FINAL · ${TRACK_LABELS[exam.track].full.toUpperCase()}`, 8.5, { bold: true, color: 110, gap: 4 })
	write([exam.author, exam.username, exam.groupName].filter(Boolean).join(' · '), 12, { bold: true, gap: 2 })
	const dateStr = new Date(exam.fichaSealedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
	const times = [`Ficha sellada a las ${formatHour(exam.fichaSealedAt)}`, exam.entregaSentAt ? `Entrega a las ${formatHour(exam.updatedAt)}` : 'Paso 2 pendiente'].join(' · ')
	write(`${dateStr} · ${times}`, 10, { color: 90, gap: 12 })
	doc.setDrawColor(210).setLineWidth(0.75).line(margin, y, page.width - margin, y)
	y += 18

	write('Paso 1 · Ficha previa (sin IA)', 15, { bold: true, gap: 12 })
	if (exam.track === 'rp') {
		listSection('Cosas que notó jugando', exam.ficha.observations)
		section('El momento que va a mejorar', exam.ficha.moment)
		listSection('3 ideas distintas', exam.ficha.ideas, ['A.', 'B.', 'C.'])
		section('Cuál eligió y por qué', exam.ficha.choiceReason)
		listSection('En qué se va a notar', exam.ficha.signals)
		section('Qué NO va a tocar', exam.ficha.outOfScope)
	} else {
		section('Ticket de Linear', exam.ficha.ticket)
		listSection('3 formas distintas de resolver «Tu decisión»', exam.ficha.ideas, ['A.', 'B.', 'C.'])
		section('Cuál eligió y por qué', exam.ficha.choiceReason)
		listSection('2 señales concretas de que quedó bien hecho', exam.ficha.signals)
		section('Qué queda fuera de alcance', exam.ficha.outOfScope)
	}
	mediaSection('Antes', exam.ficha.before)

	if (exam.entrega) {
		room(48)
		doc.setDrawColor(210).setLineWidth(0.75).line(margin, y, page.width - margin, y)
		y += 18
		write('Paso 2 · Trabajo con IA y cierre', 15, { bold: true, gap: 12 })
		mediaSection(exam.track === 'rp' ? 'Primer mensaje a Codex' : 'Primer mensaje al agente', exam.entrega.firstPrompt)
		if (exam.track === 'rp') {
			room(36)
			write('BITÁCORA DE RONDAS', 8.5, { bold: true, color: 110, gap: 6 })
			exam.entrega.rounds.forEach((round, index) => {
				room(54)
				write(`Ronda ${index + 1}`, 11, { bold: true, gap: 3 })
				write(`Pedí: ${round.asked}`, 10.5, { indent: 12, gap: 2 })
				write(`Jugué y vi: ${round.saw}`, 10.5, { indent: 12, gap: 2 })
				write(`Ajusté o quité: ${round.adjusted}`, 10.5, { indent: 12, gap: 10 })
			})
		} else {
			section('Pasada de cuidado', exam.entrega.careLine)
			section('Pull Request en GitHub', exam.entrega.prUrl)
		}
		mediaSection('Después', exam.entrega.after)
	}

	doc.save(`examen-${exam.track}-${slug(exam.author)}.pdf`)
}
