import type { BugDraft, BugFile } from '../../shared/bugs'
import { fileUrl } from './BugReport'

export interface PdfAuthor { name: string; username?: string }

// The PDF's built-in Helvetica only knows Latin-1 and a few typographic marks; anything else (emoji, mostly) would print as garbage.
const latin = (text: string) => text.replace(/[^\n\x20-\x7e\xa0-\xff‘’“”–—…•€]/g, '').trim()
const slug = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'alumno'

/** Any capture the browser can show becomes a JPEG the PDF can hold, at most 1600 px wide so the file stays light. */
async function asJpeg(file: BugFile) {
	// The page already shows these captures, and it reuses an image it holds; `fetch` would download it again.
	const image = new Image()
	image.src = fileUrl(file)
	await image.decode()
	const scale = Math.min(1, 1600 / image.naturalWidth), canvas = document.createElement('canvas')
	canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale)
	const context = canvas.getContext('2d')!
	context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
	context.drawImage(image, 0, 0, canvas.width, canvas.height)
	return { data: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height }
}

/** Builds the report as a Letter PDF and downloads it. jsPDF loads only here, so nobody pays for it until they press the button. */
export async function downloadReportPdf(draft: BugDraft, author: PdfAuthor, at = Date.now()) {
	const [{ jsPDF }, captures] = await Promise.all([
		import('jspdf'),
		Promise.all(draft.evidence.filter((file) => file.kind === 'image').map((file) => asJpeg(file).catch(() => null))),
	])
	const doc = new jsPDF({ unit: 'pt', format: 'letter' })
	const page = { width: doc.internal.pageSize.getWidth(), height: doc.internal.pageSize.getHeight() }, margin = 56, width = page.width - margin * 2
	let y = margin
	const room = (needed: number) => { if (y + needed > page.height - margin) { doc.addPage(); y = margin } }
	const write = (text: string, size: number, { bold = false, color = 20, gap = 0, indent = 0 } = {}) => {
		doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color)
		const lineHeight = size * 1.35
		for (const line of doc.splitTextToSize(latin(text), width - indent) as string[]) { room(lineHeight); doc.text(line, margin + indent, y + size); y += lineHeight }
		y += gap
	}
	const section = (label: string, text: string) => {
		if (!text.trim()) return
		room(40)
		write(label.toUpperCase(), 8.5, { bold: true, color: 120, gap: 3 })
		write(text, 11.5, { gap: 16 })
	}

	write('REPORTE DE BUG', 8.5, { bold: true, color: 120, gap: 4 })
	write([author.name, author.username].filter(Boolean).join(' · '), 11, { color: 60, gap: 1 })
	write(new Date(at).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }), 11, { color: 60, gap: 14 })
	doc.setDrawColor(210).setLineWidth(0.75).line(margin, y, page.width - margin, y)
	y += 22
	write(draft.title || 'Sin título', 20, { bold: true, gap: 18 })
	section('Qué pasa', draft.actual)
	section('Qué debería pasar', draft.expected)
	const steps = draft.steps.map((step) => step.trim()).filter(Boolean)
	if (steps.length) {
		room(40)
		write('PASOS DESDE QUE ABRES EL JUEGO', 8.5, { bold: true, color: 120, gap: 3 })
		steps.forEach((step, index) => {
			room(16)
			doc.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(120).text(`${index + 1}.`, margin, y + 11.5)
			write(step, 11.5, { indent: 20, gap: 3 })
		})
		y += 13
	}
	section('Cuándo NO pasa', draft.unless)
	if (draft.times !== '') section('Cuántas veces seguidas lo hiciste pasar', String(draft.times))

	const videos = draft.evidence.filter((file) => file.kind === 'video')
	// Each capture fills the width, short enough that two tall ones do not need a page each.
	const fit = (capture: { width: number; height: number }) => Math.min(width / capture.width, (page.height - margin * 2) * 0.6 / capture.height)
	if (draft.evidence.length) {
		// The label moves to the next page with the first capture rather than stay alone at the bottom.
		const first = captures[0]
		room(24 + (first ? first.height * fit(first) : 0))
		write('EVIDENCIA', 8.5, { bold: true, color: 120, gap: 8 })
		for (const capture of captures) {
			if (!capture) { write('Una captura no se pudo incluir.', 10, { color: 120, gap: 8 }); continue }
			const scale = fit(capture), w = capture.width * scale, h = capture.height * scale
			room(h)
			doc.addImage(capture.data, 'JPEG', margin, y, w, h)
			doc.setDrawColor(225).rect(margin, y, w, h)
			y += h + 14
		}
		for (const video of videos) write(`Video adjunto: ${video.name} (está en XP Canvas).`, 10.5, { color: 90, gap: 4 })
	}
	doc.save(`reporte-bug-${slug(author.name)}.pdf`)
}
