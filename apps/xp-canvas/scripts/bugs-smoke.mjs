import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
/** Every screen is saved, and none of them may show the game character's name. */
const shot = async (page, name) => {
	assert.doesNotMatch(await page.locator('body').innerText(), /leito/i, `${name} shows a word that must stay out of the page`)
	// Entrances and state changes finish before the picture.
	await page.waitForTimeout(700)
	await page.screenshot({ path: join(shots, `${name}.png`) })
}
const NAMES = ['Alumno QA', 'Ana Prueba', 'Beto Ensayo', 'Caro Muestra', 'Dani Ficticio', 'Eli Ejemplo', 'Fer Simulado', 'Gabi Demo', 'Hugo Inventado', 'Iris Maqueta', 'Juan Modelo', 'Kari Borrador', 'Luis Boceto', 'Mar Plantilla']
const REPORT = {
	title: 'La palanca del puente no baja el puente',
	actual: 'Jalo la palanca que está junto al río y se oye el clic, pero el puente se queda arriba.',
	expected: 'El puente debería bajar para poder cruzar el río.',
	steps: ['Escribe /caso en el chat para empezar', 'Camina al río que está frente a la casa', 'Jala la palanca de piedra dos veces seguidas'],
	unless: 'Si jalo la palanca una sola vez y espero, el puente baja bien.',
	frequency: 'always',
}

try {
	const teacher = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } })
	assert.equal((await teacher.request.post('/api/portal/login', { data: { username: 'leo', password: process.env.PORTAL_QA_PASSWORD ?? 'qa-teacher-password-only-local' } })).status(), 200)
	const run = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
	const group = await (await teacher.request.post('/api/portal/groups', { data: { name: `Resolución de problemas ${run}` } })).json()
	const other = await (await teacher.request.post('/api/portal/groups', { data: { name: `Otro grupo ${run}` } })).json()
	// The first student uses the QA account's matrícula when this state does not have it yet.
	const taken = (await (await teacher.request.get('/api/portal/roster')).json()).students.some((student) => student.username === 'QA0001')
	const usernames = NAMES.map((_, index) => index === 0 && !taken ? 'QA0001' : `Q${run}${String(index).padStart(2, '0')}`)
	assert.equal((await teacher.request.post('/api/portal/students', { data: { groupId: group.id, students: NAMES.map((name, index) => ({ username: usernames[index], name })) } })).status(), 201)
	assert.equal((await teacher.request.post('/api/portal/students', { data: { groupId: other.id, students: [{ username: `Q${run}99`, name: 'Zoe Aparte' }] } })).status(), 201)
	const roster = (await (await teacher.request.get('/api/portal/roster')).json()).students
	const idOf = (username) => roster.find((student) => student.username === username).id
	const passwords = new Map()

	/** A student past the first login and the welcome, like the ones in class. */
	async function enter(username) {
		const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } })
		const password = `qa-${randomUUID()}`
		passwords.set(username, password)
		assert.equal((await context.request.post('/api/portal/login', { data: { username, password: username } })).status(), 200)
		assert.equal((await context.request.post('/api/portal/password', { data: { password } })).status(), 200)
		assert.equal((await context.request.get('/api/portal/bugs')).status(), 403, 'the welcome comes first')
		const pass = await (await context.request.get('/api/portal/pass')).json()
		assert.equal((await context.request.put('/api/portal/pass', { data: { draft: { ...pass.draft, step: 4, opened: true, signature: { kind: 'drawn', strokes: [[[20, 100], [100, 45], [160, 220]]] } }, revision: pass.revision, completed: true } })).status(), 200)
		return context
	}
	const bugs = async (context) => (await context.request.get('/api/portal/bugs')).json()
	const upload = (context, number, data, type = 'image/png', name = 'captura.png') => context.request.post(`/api/portal/bugs/files?case=${number}`, { headers: { 'content-type': type, 'x-file-name': encodeURIComponent(name) }, data })
	const send = (context, number, report) => context.request.put(`/api/portal/bugs/reports/${number}`, { data: report })

	// A capture to upload: a labelled placeholder, not a picture of the game.
	const painter = await teacher.newPage()
	await painter.setViewportSize({ width: 1280, height: 720 })
	await painter.setContent('<body style="margin:0;display:grid;place-items:center;height:100vh;background:linear-gradient(#7db7e8 0 55%,#5c9c4a 55% 100%);font:600 44px sans-serif;color:#fff"><div style="background:#0009;padding:24px 40px">Captura de prueba · QA</div></body>')
	const png = await painter.screenshot()
	await painter.close()
	const clips = mkdtempSync(join(tmpdir(), 'bugs-smoke-'))
	let mp4 = null
	try { execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=30', '-pix_fmt', 'yuv420p', join(clips, 'video.mp4')]); mp4 = readFileSync(join(clips, 'video.mp4')) }
	catch { console.warn('ffmpeg is missing: the video part of the walk is skipped.') }

	// --- The server's rules, without the page ---
	const anonymous = await browser.newContext({ baseURL })
	assert.equal((await anonymous.request.get('/api/portal/bugs')).status(), 401)
	const students = []
	for (const username of usernames.slice(0, 12)) students.push({ username, id: idOf(username), context: await enter(username) })
	// Twelve students open the page at once: each one gets a different case from 4 to 20, and it does not change.
	const first = await Promise.all(students.map(({ context }) => bugs(context)))
	const numbers = first.map((state) => state.cases[0].number)
	assert.deepEqual(first.map((state) => [state.role, state.cases.length, state.canTakeAnother]), students.map(() => ['student', 1, false]))
	assert(numbers.every((number) => number >= 4 && number <= 20), `cases from 4 to 20: ${numbers}`)
	assert.equal(new Set(numbers).size, numbers.length, `no case twice in a group: ${numbers}`)
	assert.deepEqual((await Promise.all(students.map(({ context }) => bugs(context)))).map((state) => state.cases[0].number), numbers, 'the case stays')
	students.forEach((student, index) => { student.number = numbers[index] })
	const [qa, ana, beto, caro] = students
	// Another group hands out its own 4 to 20.
	const zoe = await enter(`Q${run}99`)
	assert.equal((await bugs(zoe)).cases.length, 1)

	// Evidence: only real images and videos, and only on a case of one's own. The size limits are in worker/bugs.test.ts:
	// the dev server drops a request that is refused while its body is still arriving.
	assert.equal((await upload(ana.context, ana.number, Buffer.from('<script>alert(1)</script>'), 'image/png')).status(), 400, 'a file that is not what it says')
	assert.equal((await upload(ana.context, ana.number, Buffer.from('%PDF-1.4'), 'application/pdf', 'tarea.pdf')).status(), 415)
	assert.equal((await upload(ana.context, qa.number, png)).status(), 404, 'not on someone else\'s case')
	assert.equal((await upload(ana.context, 1, png)).status(), 404, 'not on Leo\'s examples')
	const anaShot = await (await upload(ana.context, ana.number, png)).json()
	assert.deepEqual([anaShot.kind, anaShot.size], ['image', png.length])
	// The biggest video the page promises goes through whole.
	const big = Buffer.alloc(50 * 1024 * 1024); big.write('ftypisom', 4, 'latin1')
	const bigVideo = await upload(ana.context, ana.number, big, 'video/mp4', 'largo.mp4')
	assert.equal(bigVideo.status(), 201, 'a 50 MB video')
	const stored = await ana.context.request.get(`/api/portal/bugs/files/${(await bigVideo.json()).id}`, { headers: { range: 'bytes=0-11' } })
	assert.deepEqual([stored.status(), stored.headers()['content-range']], [206, `bytes 0-11/${big.length}`])

	// An incomplete report is refused in plain words; a complete one goes in.
	const incomplete = await send(ana.context, ana.number, { ...REPORT, steps: ['Solo un paso'], frequency: '', evidence: [] })
	assert.equal(incomplete.status(), 400)
	assert.equal((await incomplete.json()).error, 'Escribe al menos dos pasos para repetirlo. Elige cada cuánto pasa. Sube al menos una captura.')
	assert.equal((await send(ana.context, ana.number, { ...REPORT, evidence: [{ id: randomUUID() }] })).status(), 400, 'evidence that was never uploaded')
	assert.equal((await send(ana.context, qa.number, { ...REPORT, evidence: [anaShot] })).status(), 404, 'not on someone else\'s case')
	assert.equal((await ana.context.request.post('/api/portal/bugs/cases')).status(), 409, 'no second case before the first report')
	const sent = await send(ana.context, ana.number, { ...REPORT, title: 'El cofre se vacía al cerrarlo', evidence: [anaShot] })
	assert.equal(sent.status(), 200)
	const anaReport = (await sent.json()).report
	assert.deepEqual([anaReport.author, anaReport.caseNumber, anaReport.verdict, anaReport.revision, anaReport.evidence.length], ['Ana Prueba', ana.number, null, 1, 1])
	// The 50 MB video was left out of the report, so it is gone.
	assert.equal((await ana.context.request.get(`/api/portal/bugs/files/${(await bigVideo.json()).id}`)).status(), 404)

	// A student reads only their own: someone else's report and files answer like ones that do not exist.
	for (const context of [beto.context, zoe, anonymous]) {
		const expected = context === anonymous ? 401 : 404
		assert.equal((await context.request.get(`/api/portal/bugs/reports/${ana.id}/${ana.number}`)).status(), expected)
		assert.equal((await context.request.get(`/api/portal/bugs/files/${anaShot.id}`)).status(), expected)
		assert.equal((await context.request.post(`/api/portal/bugs/reports/${ana.id}/${ana.number}/verdict`, { data: { verdict: 'repeated', note: '', revision: 1 } })).status(), expected)
	}
	assert.equal((await beto.context.request.get(`/api/portal/bugs/reports/teacher/1`)).status(), 404)
	assert.equal((await send(beto.context, ana.number, { ...REPORT, evidence: [anaShot] })).status(), 404)
	assert.equal((await send(beto.context, 1, { ...REPORT, evidence: [anaShot] })).status(), 404)
	assert.doesNotMatch(JSON.stringify(await bugs(beto.context)), /Ana Prueba|El cofre/, 'a student\'s page carries nothing of another student')
	assert.equal((await ana.context.request.get(`/api/portal/bugs/reports/${ana.id}/${ana.number}`)).status(), 200)
	assert.equal((await ana.context.request.get(`/api/portal/bugs/files/${anaShot.id}`)).status(), 200)
	assert.equal((await ana.context.request.post(`/api/portal/bugs/reports/${ana.id}/${ana.number}/verdict`, { data: { verdict: 'repeated', note: '', revision: 1 } })).status(), 404, 'a student cannot judge their own report')

	// Leo's verdict names the revision he read. A resend clears "no pude"; a report he repeated is closed.
	const verdict = (student, data) => teacher.request.post(`/api/portal/bugs/reports/${student.id}/${student.number}/verdict`, { data })
	assert.equal((await verdict(ana, { verdict: 'failed', note: 'No encontré el cofre.', revision: 1 })).status(), 200)
	assert.deepEqual((({ verdict, note }) => [verdict, note])((await bugs(ana.context)).cases[0].report), ['failed', 'No encontré el cofre.'])
	const again = (await (await send(ana.context, ana.number, { ...REPORT, title: 'El cofre junto a la cama se vacía al cerrarlo', evidence: [anaShot] })).json()).report
	assert.deepEqual([again.verdict, again.note, again.revision], [null, '', 2])
	assert.equal((await verdict(ana, { verdict: 'repeated', note: '', revision: 1 })).status(), 409, 'a verdict on the text Leo did not read')
	assert.equal((await verdict(ana, { verdict: 'repeated', note: '', revision: 2 })).status(), 200)
	assert.equal((await send(ana.context, ana.number, { ...REPORT, evidence: [anaShot] })).status(), 409, 'a repeated bug is closed')

	// "Quiero otro caso": one that nobody in the group holds, and the first one stays.
	const more = await ana.context.request.post('/api/portal/bugs/cases')
	assert.equal(more.status(), 201)
	const anaCases = (await more.json()).cases.map((item) => item.number)
	assert.deepEqual([anaCases.length, anaCases[0]], [2, ana.number])
	assert(!numbers.includes(anaCases[1]) && anaCases[1] >= 4 && anaCases[1] <= 20)
	assert.equal((await ana.context.request.post('/api/portal/bugs/cases')).status(), 409)

	// Leo's examples are cases 1 to 3 and nothing else.
	assert.equal((await send(teacher, 4, { ...REPORT, evidence: [] })).status(), 404)
	assert.equal((await upload(teacher, 4, png)).status(), 404)

	// More of the group in different states, so Leo's list looks like a class in progress.
	const OTHERS = [
		[beto, null, { title: 'El horno no prende con carbón', actual: 'Pongo carbón y hierro en el horno y la flecha nunca avanza.', expected: 'El horno debería prender y fundir el hierro.', steps: ['Abre el horno de la cocina', 'Pon carbón abajo y hierro arriba', 'Espera diez segundos'], unless: 'Con madera en lugar de carbón sí prende.', frequency: 'always' }],
		[caro, 'failed', { title: 'La cama no deja dormir de noche', actual: 'Le doy clic a la cama cuando ya es de noche y no pasa nada.', expected: 'Debería dormir y amanecer.', steps: ['Espera a que se haga de noche', 'Dale clic derecho a la cama roja'], unless: 'La cama azul del segundo piso sí funciona.', frequency: 'sometimes' }],
	]
	for (const [student, outcome, report] of OTHERS) {
		const file = await (await upload(student.context, student.number, png)).json()
		assert.equal((await send(student.context, student.number, { ...report, evidence: [file] })).status(), 200)
		if (outcome) assert.equal((await verdict(student, { verdict: outcome, note: 'Dormí sin problema la primera noche. ¿En cuál cama fue?', revision: 1 })).status(), 200)
	}

	// --- The student's walk, in the browser ---
	const visitor = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } })
	const page = await visitor.newPage(); watch(page)
	await page.goto('/bugs')
	await page.getByRole('heading', { name: 'Entra a tus clases' }).waitFor()
	await shot(page, 'alumno-01-inicia-sesion')
	await page.getByLabel('Matrícula').fill(qa.username)
	await page.getByLabel('Contraseña', { exact: true }).fill(passwords.get(qa.username))
	await page.getByRole('button', { name: 'Entrar' }).click()
	await page.getByRole('heading', { name: `Tu caso es el ${qa.number}` }).waitFor()
	assert.equal(new URL(page.url()).pathname, '/bugs', 'signing in comes back to /bugs')
	await page.getByText(`/caso ${qa.number}`).waitFor()
	// Under the number, what a player said about this case and what to do with it. Only this case's complaint reaches the page.
	const complaintOf = async (context, number) => (await bugs(context)).cases.find((item) => item.number === number).complaint
	const qaComplaint = await complaintOf(qa.context, qa.number)
	assert.match(qaComplaint, /^«.+»$/)
	assert.deepEqual(await page.locator('.bug-complaint').locator('figcaption, blockquote, p').allInnerTexts(), ['Un jugador dijo', qaComplaint, 'Tu trabajo es encontrar cuándo pasa y cuándo no.'])
	assert.equal((JSON.stringify(await bugs(qa.context)).match(/«/g) ?? []).length, 1, 'one case, one complaint')
	await shot(page, 'alumno-02-su-caso')

	// Sending it empty lists everything that is missing and sends nothing.
	await page.getByRole('button', { name: 'Enviar reporte' }).click()
	const missing = page.locator('.bug-form__missing li')
	assert.deepEqual(await missing.allInnerTexts(), ['Ponle un título a tu reporte.', 'Cuenta qué pasa.', 'Di qué debería pasar.', 'Escribe al menos dos pasos para repetirlo.', 'Cuenta algo parecido que sí funciona bien.', 'Elige cada cuánto pasa.', 'Sube al menos una captura.'])
	// The list stays by the button, where the student is looking, and each line leads to its field.
	await page.waitForTimeout(200)
	assert.deepEqual(await page.evaluate(() => { const box = document.querySelector('.bug-form__missing').getBoundingClientRect(); return [box.top >= 0, box.bottom <= innerHeight] }), [true, true], 'what is missing is on screen, whole')
	await shot(page, 'alumno-03-incompleto')
	assert.equal((await bugs(qa.context)).cases[0].report, null)
	await missing.first().getByRole('button').click()
	assert.equal(await page.evaluate(() => document.activeElement?.id), 'bug-title', 'a line of the list leads to its field')

	await page.locator('#bug-title').fill(REPORT.title)
	await page.locator('#bug-actual').fill(REPORT.actual)
	await page.locator('#bug-expected').fill(REPORT.expected)
	// Steps: Enter adds the next one, the button adds another, and one is taken away.
	await page.locator('#bug-step-0').fill(REPORT.steps[0])
	await page.locator('#bug-step-1').fill(REPORT.steps[1])
	await page.locator('#bug-step-1').press('Enter')
	await page.locator('#bug-step-2').fill(REPORT.steps[2])
	await page.getByRole('button', { name: 'Agregar paso' }).click()
	await page.locator('#bug-step-3').fill('Un paso de más')
	assert.equal(await page.locator('.bug-form__steps li').count(), 4)
	assert.deepEqual(await missing.allInnerTexts(), ['Cuenta algo parecido que sí funciona bien.', 'Elige cada cuánto pasa.', 'Sube al menos una captura.'], 'each fix takes its line away')
	await page.getByRole('button', { name: 'Quitar el paso 4' }).click()
	assert.equal(await page.locator('.bug-form__steps li').count(), 3)
	await page.locator('#bug-unless').fill(REPORT.unless)
	await page.getByText('Siempre', { exact: true }).click()
	// Evidence: one capture chosen from the disk, one pasted, a file that does not belong, and a short video.
	const files = page.locator('.bug-form__drop input[type=file]')
	await files.setInputFiles({ name: 'captura-puente.png', mimeType: 'image/png', buffer: png })
	await page.locator('.bug-form__drop figure img').first().waitFor()
	await page.evaluate(async (bytes) => {
		const data = new DataTransfer()
		data.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }))
		document.querySelector('#bug-unless').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
	}, [...png])
	await page.locator('.bug-form__drop figure img').nth(1).waitFor()
	// A capture taken out stops counting against the case.
	await files.setInputFiles({ name: 'de-mas.png', mimeType: 'image/png', buffer: png })
	const extra = page.locator('.bug-form__drop figure img').nth(2)
	await extra.waitFor()
	const extraUrl = new URL(await extra.getAttribute('src'), baseURL).pathname
	assert.equal((await qa.context.request.get(extraUrl)).status(), 200)
	// It is taken out while another one is still going up, and it does not come back when that one lands.
	let release
	const held = new Promise((resolve) => { release = resolve })
	await page.route('**/api/portal/bugs/files?*', async (route) => { await held; await route.continue() })
	await files.setInputFiles({ name: 'tarde.png', mimeType: 'image/png', buffer: png })
	await page.locator('.bug-form__uploading').waitFor()
	await page.getByRole('button', { name: 'Quitar la captura de-mas.png' }).click()
	release()
	await page.getByRole('button', { name: 'Quitar la captura tarde.png' }).waitFor()
	await page.unroute('**/api/portal/bugs/files?*')
	assert.equal(await page.getByRole('button', { name: 'Quitar la captura de-mas.png' }).count(), 0, 'a capture taken out during an upload stays out')
	await page.getByRole('button', { name: 'Quitar la captura tarde.png' }).click()
	assert.equal(await page.locator('.bug-form__drop figure').count(), 2)
	await assert.doesNotReject(async () => { for (let tries = 0; (await qa.context.request.get(extraUrl)).status() !== 404; tries++) { if (tries > 20) throw new Error('the removed capture is still stored'); await page.waitForTimeout(100) } })
	await files.setInputFiles({ name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') })
	await page.getByText('Ese archivo no sirve aquí. Sube capturas PNG o JPG, o un video MP4 o WebM.').waitFor()
	if (mp4) {
		await files.setInputFiles({ name: 'puente.mp4', mimeType: 'video/mp4', buffer: mp4 })
		await page.locator('.bug-form__drop figure video').waitFor()
	}
	await page.locator('.bug-form__drop figure img').nth(1).evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
	await page.locator('.bug-form__drop').scrollIntoViewIfNeeded()
	await shot(page, 'alumno-04-lleno')
	// A reload keeps what was written.
	await page.reload()
	await page.locator('#bug-title').waitFor()
	assert.equal(await page.locator('#bug-title').inputValue(), REPORT.title)
	assert.equal(await page.locator('.bug-form__drop figure').count(), mp4 ? 3 : 2)
	await page.getByRole('button', { name: 'Enviar reporte' }).click()
	await page.locator('.bug-outcome').getByText('Enviado').waitFor()
	assert.match(await page.locator('.bug-outcome p').innerText(), /^Leo lo va a seguir tal cual en clase\. Llegó a las? \d{1,2}:\d{2} [ap]\.\s?m\.$/)
	await page.locator('.bug-shots img').first().evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
	// The page goes back to the top, where the state of the report is.
	assert((await page.locator('.bug-outcome').boundingBox()).y > 0, 'the state is on screen after sending')
	await shot(page, 'alumno-05-enviado')
	const qaReport = (await bugs(qa.context)).cases[0].report
	assert.deepEqual([qaReport.title, qaReport.steps, qaReport.frequency, qaReport.evidence.map((file) => file.kind)], [REPORT.title, REPORT.steps, 'always', ['image', 'image', ...(mp4 ? ['video'] : [])]])

	// Correcting and resending.
	await page.getByRole('button', { name: 'Corregir' }).click()
	await page.locator('#bug-step-2').fill('Jala la palanca de piedra dos veces seguidas, sin esperar')
	await page.getByRole('button', { name: 'Reenviar reporte' }).click()
	await page.locator('.bug-steps').getByText('sin esperar').waitFor()
	await shot(page, 'alumno-06-corregido')
	assert.equal((await bugs(qa.context)).cases[0].report.revision, 2)

	// --- Leo's walk ---
	const desk = await teacher.newPage(); watch(desk)
	await desk.goto('/bugs')
	// Leo chooses the group once; the page remembers it.
	await desk.getByLabel('Grupo').selectOption(group.id)
	const cell = desk.locator('.bug-cell', { hasText: 'Alumno QA' })
	await cell.waitFor()
	// Every student of the group is listed with their case and state; the other group's are not.
	assert.equal(await desk.locator('.bug-list:not([aria-label="Tus ejemplos"]) .bug-cell').count(), NAMES.length + 1, 'fourteen students, one of them with two cases')
	assert.equal(await desk.locator('.bug-cell', { hasText: 'Zoe Aparte' }).count(), 0)
	assert.deepEqual((await desk.locator('.bug-list h2').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ')), ['Recibidos 4', 'Sin reporte 11', 'Tus ejemplos'])
	// A verdict is a state of a received report, written on its tile; the ones waiting for Leo come first.
	assert.deepEqual(await desk.locator('.bug-list[aria-label="Recibidos"] .bug-cell').evaluateAll((cells) => cells.map((cell) => [cell.dataset.status, cell.querySelector('.bug-cell__state')?.textContent ?? ''])), [['sent', 'Por probar'], ['sent', 'Por probar'], ['failed', 'No pude repetirlo'], ['repeated', 'Lo repetí']])
	// Name, title and state start on one left edge in every tile, and the states of a row sit at one height.
	const edges = await desk.locator('.bug-list[aria-label="Recibidos"] .bug-cell').evaluateAll((cells) => cells.map((cell) => { const box = (selector) => cell.querySelector(selector).getBoundingClientRect(), left = cell.getBoundingClientRect().left; return { lefts: ['strong', 'small', '.bug-cell__state'].map((selector) => Math.round(box(selector).left - left)), state: Math.round(box('.bug-cell__state').bottom) } }))
	assert(edges.every((edge) => new Set(edge.lefts).size === 1 && edge.lefts[0] === edges[0].lefts[0]) && new Set(edges.map((edge) => edge.state)).size === 1, `the tiles line up: ${JSON.stringify(edges)}`)
	// Leo's own examples wait for nobody: no state on them until he gives one a verdict.
	assert.equal(await desk.locator('.bug-list[aria-label="Tus ejemplos"] .bug-mark, .bug-list[aria-label="Sin reporte"] .bug-mark').count(), 0)
	assert.equal(await desk.locator('.bug-cell', { hasText: 'Luis Boceto' }).locator('small').innerText(), 'No ha entrado')
	await shot(desk, 'profesor-01-lista')
	await cell.click()
	await desk.locator('.bug-read .bug-report__title').waitFor()
	// The report opens inside the portal, sidebar and all, like every other section.
	assert(await desk.locator('.board-sidebar').isVisible() && await desk.getByRole('heading', { level: 1, name: 'Alumno QA' }).isVisible())
	assert.equal(await desk.locator('.bug-state').innerText(), 'Por probar')
	// Leo reads the player's complaint above the report, without the line for the student.
	assert.deepEqual(await desk.locator('.bug-read .bug-complaint').locator('figcaption, blockquote, p').allInnerTexts(), ['Un jugador dijo', qaComplaint])
	assert((await desk.locator('.bug-complaint blockquote').evaluate((quote) => parseFloat(getComputedStyle(quote).fontSize))) >= 30, 'the complaint reads on a stream')
	// The two verdicts stay side by side on a laptop window too, and the note gives way.
	for (const width of [1920, 1512, 1120, 900, 700]) {
		await desk.setViewportSize({ width, height: width === 1920 ? 1080 : 700 })
		await desk.waitForTimeout(100)
		const [first, second] = await desk.locator('.bug-verdict button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()))
		const height = width === 1920 ? 1080 : 700
		assert(first.top === second.top && second.right <= width - 16 && second.bottom <= height, `the verdict buttons at ${width}: ${JSON.stringify([first, second])}`)
		assert.equal(Math.round(await desk.locator('.bug-verdict').evaluate((bar) => bar.getBoundingClientRect().bottom)), height, `the verdict bar rests on the bottom edge at ${width}`)
		if (width === 1120) await shot(desk, 'profesor-02b-reporte-en-laptop')
	}
	await desk.setViewportSize({ width: 1920, height: 1080 })
	await desk.locator('.bug-shots img').first().evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
	// Read from the back of the room on a 1080p stream: the steps are at least 30 px tall.
	const sizes = await desk.evaluate(() => ['.bug-steps span', '.bug-report__title', '.bug-report p'].map((selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)))
	assert(sizes[0] >= 30 && sizes[1] >= 44 && sizes[2] >= 26, `type for a stream: ${sizes}`)
	await shot(desk, 'profesor-02-reporte')
	// Leo marks the steps as he does them.
	await desk.locator('.bug-steps button').first().click()
	assert.equal(await desk.locator('.bug-steps button').first().getAttribute('aria-pressed'), 'true')
	await shot(desk, 'profesor-03-paso-marcado')
	await desk.locator(mp4 ? '.bug-video' : '.bug-shots').scrollIntoViewIfNeeded()
	await shot(desk, 'profesor-04-capturas-y-video')
	// A capture opens over the whole screen, and the arrows go through the rest.
	await desk.locator('.bug-shots button').first().click()
	await desk.locator('.bug-zoom img').waitFor()
	const zoomed = await desk.locator('.bug-zoom img').boundingBox()
	assert(zoomed.width >= 1800 && zoomed.height >= 950, `the capture fills the screen: ${zoomed.width}×${zoomed.height}`)
	await desk.getByText('1 de 2').waitFor()
	await desk.keyboard.press('ArrowRight')
	await desk.getByText('2 de 2').waitFor()
	await shot(desk, 'profesor-05-captura-en-grande')
	await desk.keyboard.press('Escape')
	await desk.locator('.bug-zoom').waitFor({ state: 'detached' })
	await desk.getByLabel('Nota').fill('Salió a la segunda. Buen reporte.')
	await desk.getByRole('button', { name: 'Lo repetí' }).click()
	await desk.locator('.bug-state[data-status="repeated"]').waitFor()
	assert.equal(await desk.getByRole('button', { name: 'Lo repetí' }).getAttribute('aria-pressed'), 'true')
	await desk.waitForTimeout(300)
	assert.equal(await desk.getByRole('button', { name: 'Lo repetí' }).evaluate((button) => getComputedStyle(button).backgroundColor), 'rgb(16, 185, 129)', 'the chosen verdict is filled in')
	await shot(desk, 'profesor-06-lo-repeti')
	await desk.getByRole('button', { name: 'Volver' }).click()
	await desk.locator('.bug-cell[data-status="repeated"]', { hasText: 'Alumno QA' }).waitFor()
	await shot(desk, 'profesor-07-lista-despues')
	// "No pude repetirlo" on another report.
	await desk.locator('.bug-cell', { hasText: 'Beto Ensayo' }).click()
	await desk.getByRole('button', { name: 'No pude repetirlo' }).click()
	await desk.locator('.bug-state[data-status="failed"]').waitFor()
	await desk.getByRole('button', { name: 'Volver' }).click()

	// Leo fills in an example himself, with the form the students use.
	// The examples belong to the one teacher account, so a state used before has some of them filled in already.
	const demo = (await bugs(teacher)).demos.find((item) => item.status === 'none')?.number
	assert(demo, 'the three examples are taken: use a new state folder')
	await desk.locator('.bug-cell', { hasText: `Ejemplo ${demo}` }).click()
	await desk.getByRole('heading', { name: `Caso ${demo}, de ejemplo` }).waitFor()
	const demoComplaint = (await bugs(teacher)).demos.find((item) => item.number === demo).complaint
	assert.equal(await desk.locator('.bug-complaint blockquote').innerText(), demoComplaint)
	assert.notEqual(demoComplaint, qaComplaint)
	await shot(desk, 'profesor-07b-ejemplo-con-queja')
	await desk.getByRole('button', { name: 'Enviar reporte' }).click()
	assert.equal(await desk.locator('.bug-form__missing li').count(), 7)
	await desk.locator('#bug-title').fill('El aldeano no acepta esmeraldas')
	await desk.locator('#bug-actual').fill('Le doy clic derecho al aldeano con esmeraldas en la mano y no abre el intercambio.')
	await desk.locator('#bug-expected').fill('Debería abrir la ventana de intercambio.')
	await desk.locator('#bug-step-0').fill(`Escribe /caso ${demo} en el chat`)
	await desk.locator('#bug-step-1').fill('Toma las esmeraldas del cofre y dale clic derecho al aldeano')
	await desk.locator('#bug-unless').fill('Con la mano vacía sí abre el intercambio.')
	await desk.getByText('A veces', { exact: true }).click()
	await desk.locator('.bug-form__drop input[type=file]').setInputFiles({ name: 'aldeano.png', mimeType: 'image/png', buffer: png })
	await desk.locator('.bug-form__drop figure img').first().evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
	await shot(desk, 'profesor-08-ejemplo-formulario')
	await desk.getByRole('button', { name: 'Enviar reporte' }).click()
	await desk.locator('.bug-read .bug-report__title').waitFor()
	await desk.locator('.bug-shots img').first().evaluate((image) => image.complete && image.naturalWidth > 0 || new Promise((resolve) => image.addEventListener('load', resolve)))
	assert((await desk.locator('.bug-report__title').boundingBox()).y > 0, 'the example opens from its top')
	assert.equal(await desk.locator('.bug-state').count(), 0, 'an example has no state until Leo marks it')
	assert.equal(await desk.locator('.bug-read .bug-complaint blockquote').innerText(), demoComplaint)
	await shot(desk, 'profesor-09-ejemplo-enviado')
	assert.equal((await bugs(teacher)).demos.find((item) => item.number === demo).status, 'sent')
	await desk.getByRole('button', { name: 'Volver' }).click()
	const example = desk.locator('.bug-cell', { hasText: `Ejemplo ${demo}` })
	await example.getByText('El aldeano no acepta esmeraldas').waitFor()
	assert.equal(await example.locator('.bug-mark').count(), 0, 'a filled example shows no waiting mark')
	await shot(desk, 'profesor-10-lista-con-ejemplo')

	// --- Back at the student's desk: the verdict arrives on its own, and there is another case to take ---
	await page.locator('.bug-outcome').getByText('Leo lo repitió').waitFor({ timeout: 20_000 })
	await page.getByText('Salió a la segunda. Buen reporte.').waitFor()
	assert.equal(await page.getByRole('button', { name: 'Corregir' }).count(), 0, 'a repeated bug is closed')
	await page.locator('.board-main').evaluate((main) => main.scrollTo(0, 0))
	await shot(page, 'alumno-07-leo-lo-repitio')
	await page.getByRole('button', { name: 'Quiero otro caso' }).click()
	await page.locator('.bug-tabs button').nth(1).waitFor()
	const second = (await bugs(qa.context)).cases
	assert.equal(second.length, 2)
	await page.getByRole('heading', { name: `Tu caso es el ${second[1].number}` }).waitFor()
	// The new case brings its own complaint; the first one keeps its own.
	assert.notEqual(second[1].complaint, qaComplaint)
	assert.equal(await page.locator('.bug-complaint blockquote').innerText(), second[1].complaint)
	await shot(page, 'alumno-08-otro-caso')
	// The page of a student who could not be repeated shows Leo's note and lets them correct.
	const caroPage = await caro.context.newPage(); watch(caroPage)
	await caroPage.goto('/bugs')
	await caroPage.locator('.bug-outcome').getByText('Leo no pudo repetirlo').waitFor()
	await caroPage.getByRole('button', { name: 'Corregir' }).waitFor()
	assert.equal(await caroPage.getByRole('button', { name: 'Quiero otro caso' }).count(), 0, 'the correction comes before another case')
	await shot(caroPage, 'alumno-09-leo-no-pudo')

	assert.deepEqual(errors, [])
	console.log(`Bugs smoke passed. Captures in ${shots}`)
} finally {
	await browser.close()
}
