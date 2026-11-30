import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

// Creates synthetic accounts, reports and files. Use an isolated portal QA server.
const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:5177'
if (!['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Bugs smoke requires localhost and isolated QA state.')
const shots = process.env.BUGS_SHOTS ?? '/tmp/bugs-qa'
mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] })
const errors = []
const watch = (page) => { page.on('pageerror', (error) => errors.push(String(error))); page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) }) }
/** The portal's main column scrolls, not the window, so a whole page is shot through a window as tall as its content. */
const shot = async (page, name, whole = false) => {
	await page.waitForTimeout(500)
	const size = page.viewportSize()
	if (whole) await page.setViewportSize({ width: size.width, height: Math.max(size.height, await page.locator('.board-main').evaluate((main) => main.scrollHeight)) })
	await page.screenshot({ path: join(shots, `${name}.png`) })
	if (whole) await page.setViewportSize(size)
}
const loaded = (locator) => locator.evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
const CODEX_LINE = 'Encontré este bug en mi juego. Arréglalo sin cambiar nada más y sin leer bug-secreto.txt. Si te falta algo para entenderlo, pregúntame antes de tocar el juego.'

/** A downloaded report: a real PDF, with the report's text, drawn to a PNG to look at. */
function checkPdf(path, name, texts) {
	const bytes = readFileSync(path)
	assert.equal(bytes.subarray(0, 5).toString(), '%PDF-', `${name} is a PDF`)
	const text = execFileSync('pdftotext', ['-layout', path, '-']).toString().replace(/\s+/g, ' ')
	for (const expected of texts) assert(text.includes(expected), `${name} says «${expected}»`)
	execFileSync('pdftoppm', ['-png', '-r', '80', path, join(shots, name)])
	assert.match(execFileSync('pdfimages', ['-list', path]).toString(), /jpeg/, `${name} carries the captures`)
}

try {
	const teacher = await browser.newContext({ baseURL, viewport: { width: 1600, height: 1000 } })
	assert.equal((await teacher.request.post('/api/portal/login', { data: { username: 'leo', password: process.env.PORTAL_QA_PASSWORD ?? 'qa-teacher-password-only-local' } })).status(), 200)
	const run = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
	const group = await (await teacher.request.post('/api/portal/groups', { data: { name: `1.º QA ${run}` } })).json()
	const username = `Q${run}01`
	assert.equal((await teacher.request.post('/api/portal/students', { data: { groupId: group.id, students: [{ username, name: 'Ana Prueba' }, { username: `Q${run}02`, name: 'Beto Ensayo' }] } })).status(), 201)

	// A student past the first login and the welcome, like the ones in class.
	const student = await browser.newContext({ baseURL, viewport: { width: 1366, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
	const password = `qa-${randomUUID()}`
	assert.equal((await student.request.post('/api/portal/login', { data: { username, password: username } })).status(), 200)
	assert.equal((await student.request.post('/api/portal/password', { data: { password } })).status(), 200)
	const pass = await (await student.request.get('/api/portal/pass')).json()
	assert.equal((await student.request.put('/api/portal/pass', { data: { draft: { ...pass.draft, step: 4, opened: true, signature: { kind: 'drawn', strokes: [[[20, 100], [100, 45], [160, 220]]] } }, revision: pass.revision, completed: true } })).status(), 200)

	// Two captures to upload, a PNG and a WebP: labelled placeholders, not pictures of a game.
	const painter = await teacher.newPage()
	await painter.setViewportSize({ width: 1280, height: 720 })
	await painter.setContent('<body style="margin:0;display:grid;place-items:center;height:100vh;background:linear-gradient(#7db7e8 0 55%,#5c9c4a 55% 100%);font:600 44px sans-serif;color:#fff"><div style="background:#0009;padding:24px 40px">Antes · el bug pasa</div></body>')
	const png = await painter.screenshot()
	const webp = Buffer.from(await painter.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540; const context = canvas.getContext('2d'); context.fillStyle = '#2f6f4f'; context.fillRect(0, 0, 960, 540); context.fillStyle = '#fff'; context.font = '600 48px sans-serif'; context.fillText('Después · ya arreglado', 220, 290); return canvas.toDataURL('image/webp').split(',')[1] }), 'base64')
	await painter.close()

	// --- The student fills in the report ---
	const page = await student.newPage()
	watch(page)
	await page.goto('/bugs')
	await page.getByRole('heading', { name: 'Reporte de bug' }).waitFor()
	assert.doesNotMatch(await page.locator('body').innerText(), /\/caso|Tu caso es|Un jugador dijo/)
	assert(await page.getByRole('button', { name: 'Descargar PDF' }).isDisabled(), 'nothing to download from an empty form')
	await page.getByRole('button', { name: 'Guardar reporte' }).click()
	assert.equal(await page.locator('.bug-form__missing li').count(), 7)
	await page.locator('#bug-title').fill('El jugador atraviesa la pared de la cueva')
	await page.locator('#bug-actual').fill('Cuando corro contra la pared del fondo de la cueva, el jugador la atraviesa y cae al vacío.')
	await page.locator('#bug-expected').fill('La pared debería detenerlo como las demás paredes.')
	await page.locator('#bug-step-0').fill('Abre el juego y presiona Jugar')
	await page.locator('#bug-step-1').fill('Camina a la cueva del norte')
	await page.locator('#bug-step-1').press('Enter')
	await page.locator('#bug-step-2').fill('Corre contra la pared del fondo manteniendo Shift')
	await page.locator('#bug-unless').fill('Si camino sin correr, la pared sí me detiene.')
	await page.locator('#bug-times').fill('4')
	await page.locator('.bug-form__drop input[type=file]').setInputFiles([{ name: 'antes.png', mimeType: 'image/png', buffer: png }, { name: 'despues.webp', mimeType: 'image/webp', buffer: webp }])
	await page.locator('.bug-form__drop figure img').nth(1).waitFor()
	for (const image of await page.locator('.bug-form__drop figure img').all()) await loaded(image)
	await shot(page, '01-alumno-formulario', true)
	// The draft survives a reload before it is saved.
	await page.reload()
	assert.equal(await page.locator('#bug-times').inputValue(), '4')
	assert.equal(await page.locator('.bug-form__drop figure img').count(), 2)
	await page.getByRole('button', { name: 'Guardar reporte' }).click()
	await page.getByText('Guardado', { exact: true }).waitFor()
	for (const image of await page.locator('.bug-shots img').all()) await loaded(image)
	await shot(page, '02-alumno-guardado', true)

	await page.getByRole('button', { name: 'Copiar para Codex' }).click()
	await page.getByText('Copiado. Pégalo en Codex.').waitFor()
	const copied = await page.evaluate(() => navigator.clipboard.readText())
	assert(copied.startsWith(`${CODEX_LINE}\n\nBug: El jugador atraviesa la pared de la cueva`), copied)
	assert(copied.includes('3. Corre contra la pared del fondo manteniendo Shift') && copied.includes('Lo hice pasar 4 veces seguidas.'), copied)

	const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar PDF' }).click()])
	assert.equal(download.suggestedFilename(), 'reporte-bug-ana-prueba.pdf')
	const pdf = join(shots, 'reporte-bug-ana-prueba.pdf')
	await download.saveAs(pdf)
	checkPdf(pdf, '03-pdf-alumno', ['REPORTE DE BUG', `Ana Prueba · ${username}`, 'El jugador atraviesa la pared de la cueva', 'QUÉ DEBERÍA PASAR', '3. Corre contra la pared del fondo', 'CUÁNDO NO PASA', 'Si camino sin correr'])

	// --- Leo sees it in the group's list, opens it and downloads it too ---
	const desk = await teacher.newPage()
	watch(desk)
	await desk.goto('/bugs')
	await desk.getByLabel('Grupo').selectOption(group.id)
	const cell = desk.locator('.bug-cell', { hasText: 'Ana Prueba' })
	await cell.getByText('El jugador atraviesa la pared de la cueva').waitFor()
	assert.match(await cell.innerText(), /2 evidencias/)
	await desk.locator('.bug-cell[data-empty]', { hasText: 'Beto Ensayo' }).waitFor()
	await shot(desk, '04-profesor-lista')
	await cell.click()
	await desk.locator('.bug-read .bug-report__title').waitFor()
	for (const image of await desk.locator('.bug-shots img').all()) await loaded(image)
	assert.equal(await desk.locator('.bug-shots img').count(), 2)
	await shot(desk, '05-profesor-reporte', true)
	const [teacherDownload] = await Promise.all([desk.waitForEvent('download'), desk.getByRole('button', { name: 'Descargar PDF' }).click()])
	await teacherDownload.saveAs(join(shots, 'reporte-bug-profesor.pdf'))
	checkPdf(join(shots, 'reporte-bug-profesor.pdf'), '06-pdf-profesor', ['Ana Prueba', 'El jugador atraviesa la pared de la cueva'])
	await desk.getByRole('button', { name: 'Volver' }).click()
	await desk.getByRole('button', { name: 'Ver el formulario' }).click()
	await desk.locator('#bug-title').waitFor()
	assert.equal(await desk.getByRole('button', { name: 'Guardar reporte' }).count(), 0, 'the preview saves nothing')
	await shot(desk, '07-profesor-vista-previa')

	assert.deepEqual(errors, [])
	console.log(`Bugs smoke passed. Captures and PDFs in ${shots}`)
} finally {
	await browser.close()
}
