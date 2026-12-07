import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const baseURL = process.env.BASE_URL ?? 'http://localhost:5183'
if (!['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Examen smoke requires localhost and isolated QA state.')

const shots = process.env.EXAMEN_SHOTS ?? '/home/leosan/.local/share/xp-canvas/examen-20261207/capturas'
mkdirSync(shots, { recursive: true })

const chromiumPath = process.env.CHROMIUM_PATH ?? '/home/leosan/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'
const browser = await chromium.launch({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox'] })
const errors = []
const watch = (page) => {
	page.on('pageerror', (error) => errors.push(`pageerror: ${error}`))
	page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`) })
}

const shot = async (page, name, whole = false) => {
	await page.waitForTimeout(350)
	const size = page.viewportSize()
	if (whole) {
		const contentHeight = await page.locator('.board-main').evaluate((main) => main.scrollHeight)
		await page.setViewportSize({ width: size.width, height: Math.min(3600, Math.max(size.height, contentHeight + 40)) })
		await page.waitForTimeout(150)
	}
	await page.screenshot({ path: join(shots, `${name}.png`) })
	if (whole) await page.setViewportSize(size)
}

const loaded = (locator) => locator.evaluate((image) => (image.complete && image.naturalWidth > 0) || new Promise((resolve) => image.addEventListener('load', resolve)))

function checkPdf(path, name, texts) {
	const bytes = readFileSync(path)
	assert.equal(bytes.subarray(0, 5).toString(), '%PDF-', `${name} is a PDF`)
	const text = execFileSync('pdftotext', ['-layout', path, '-']).toString().replace(/\s+/g, ' ')
	for (const expected of texts) assert(text.includes(expected), `${name} missing «${expected}»`)
	execFileSync('pdftoppm', ['-png', '-r', '80', path, join(shots, name)])
	assert.match(execFileSync('pdfimages', ['-list', path]).toString(), /jpeg/, `${name} embeds JPEG captures`)
}

async function makeCardImage(page, { bg, tag, title, subtitle }) {
	await page.setViewportSize({ width: 1280, height: 720 })
	await page.setContent(`
		<body style="margin:0;height:100vh;display:grid;place-items:center;background:${bg};font-family:system-ui,sans-serif;color:#fff">
			<div style="width:920px;padding:44px 52px;background:rgba(15,23,42,.78);border:2px solid rgba(255,255,255,.22)">
				<div style="font-size:20px;letter-spacing:.08em;text-transform:uppercase;opacity:.78;margin-bottom:14px">${tag}</div>
				<div style="font-size:46px;font-weight:700;line-height:1.15;margin-bottom:16px">${title}</div>
				<div style="font-size:26px;opacity:.9;line-height:1.4">${subtitle}</div>
			</div>
		</body>
	`)
	return await page.screenshot()
}

async function onboardStudent(username, password) {
	const ctx = await browser.newContext({ baseURL, viewport: { width: 1366, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
	assert.equal((await ctx.request.post('/api/portal/login', { data: { username, password: username } })).status(), 200)
	assert.equal((await ctx.request.post('/api/portal/password', { data: { password } })).status(), 200)
	const pass = await (await ctx.request.get('/api/portal/pass')).json()
	assert.equal((await ctx.request.put('/api/portal/pass', {
		data: { draft: { ...pass.draft, step: 4, opened: true, signature: { kind: 'drawn', strokes: [[[20, 100], [100, 45], [160, 220]]] } }, revision: pass.revision, completed: true },
	})).status(), 200)
	return ctx
}

try {
	const teacher = await browser.newContext({ baseURL, viewport: { width: 1520, height: 960 }, acceptDownloads: true })
	assert.equal((await teacher.request.post('/api/portal/login', { data: { username: 'leo', password: process.env.PORTAL_QA_PASSWORD ?? 'qa-teacher-password-only-local' } })).status(), 200)

	const rpGroup = await (await teacher.request.post('/api/portal/groups', { data: { name: '1.º · Resolución de problemas' } })).json()
	const paGroup = await (await teacher.request.post('/api/portal/groups', { data: { name: '5.º y 7.º · PA y TE' } })).json()

	assert.equal((await teacher.request.post('/api/portal/students', {
		data: { groupId: rpGroup.id, students: [{ username: 'QARP01', name: 'Sofía Méndez' }, { username: 'QARP02', name: 'Diego Morales' }, { username: 'QARP03', name: 'Mateo Silva' }] },
	})).status(), 201)
	assert.equal((await teacher.request.post('/api/portal/students', {
		data: { groupId: paGroup.id, students: [{ username: 'QAPA01', name: 'Valentina Cruz' }, { username: 'QAPA02', name: 'Emilio Vargas' }] },
	})).status(), 201)
	assert.equal((await teacher.request.post('/api/portal/students', {
		data: { groupId: null, students: [{ username: 'QA0001', name: 'Prueba Sin Grupo' }] },
	})).status(), 201)

	const sofia = await onboardStudent('QARP01', 'qa-sofia-examen-2026')
	const diego = await onboardStudent('QARP02', 'qa-diego-examen-2026')
	const valentina = await onboardStudent('QAPA01', 'qa-valentina-examen-2026')
	const unassigned = await onboardStudent('QA0001', 'qa-unassigned-2026')

	// Generate distinct synthetic test images
	const painter = await teacher.newPage()
	const rpBeforePng = await makeCardImage(painter, { bg: 'linear-gradient(135deg,#334155,#1e293b)', tag: 'RP · ANTES (SIN CAMBIOS)', title: 'Salto entre plataformas · Nivel 1', subtitle: 'Al soltar el borde el salto no responde y el jugador cae al hueco' })
	const rpPromptPng = await makeCardImage(painter, { bg: 'linear-gradient(135deg,#1e1b4b,#312e81)', tag: 'PRIMER MENSAJE A CODEX', title: '«Agrega 120 ms de coyote time al salto»', subtitle: 'Sin tocar enemigos, niveles ni gravedad base. Solo borde y polvo al despegar.' })
	const rpAfterWebp = Buffer.from(await painter.evaluate(() => {
		const c = document.createElement('canvas'); c.width = 1280; c.height = 720
		const g = c.getContext('2d')
		const grad = g.createLinearGradient(0, 0, 1280, 720); grad.addColorStop(0, '#065f46'); grad.addColorStop(1, '#10b981')
		g.fillStyle = grad; g.fillRect(0, 0, 1280, 720)
		g.fillStyle = 'rgba(15,23,42,0.75)'; g.fillRect(140, 150, 1000, 420)
		g.fillStyle = '#a7f3d0'; g.font = '600 22px sans-serif'; g.fillText('RP · DESPUÉS (CON LA MEJORA)', 200, 230)
		g.fillStyle = '#ffffff'; g.font = '700 46px sans-serif'; g.fillText('Salto con coyote time + polvo', 200, 320)
		g.fillStyle = '#e2e8f0'; g.font = '400 28px sans-serif'; g.fillText('Cruza 9 de 10 saltos al borde con nube de despegue visible', 200, 400)
		return c.toDataURL('image/webp').split(',')[1]
	}), 'base64')
	const paBeforePng = await makeCardImage(painter, { bg: 'linear-gradient(135deg,#475569,#1f2937)', tag: 'UNITY · ANTES', title: 'Inventario sin señal al equipar', subtitle: 'Al hacer clic en una ranura no hay destello ni sonido de confirmación' })
	const paPromptPng = await makeCardImage(painter, { bg: 'linear-gradient(135deg,#111827,#374151)', tag: 'PRIMER MENSAJE AL AGENTE', title: 'Ticket XP-42 · Feedback al equipar ítem', subtitle: 'Borde activo instantáneo + audio corto. Sin tocar sistema de guardado.' })
	const paAfterPng = await makeCardImage(painter, { bg: 'linear-gradient(135deg,#0f766e,#0d9488)', tag: 'UNITY · DESPUÉS', title: 'Ranura iluminada + clic táctil', subtitle: 'Destello de 140 ms, borde nítido y foco visible en teclado' })
	await painter.close()

	// --- 1. Student RP complete flow (Sofía Méndez) ---
	const rpPage = await sofia.newPage()
	watch(rpPage)
	await rpPage.goto('/examen')
	await rpPage.getByRole('heading', { name: 'Examen final' }).waitFor()
	await rpPage.getByText('1.º · Resolución de problemas').waitFor()
	await rpPage.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).click()
	assert.equal(await rpPage.locator('.exam-missing li').count(), 7)

	await rpPage.locator('#exam-observations-0').fill('Al saltar justo al borde, el botón no responde y se siente injusto')
	await rpPage.locator('#exam-observations-1').fill('Al despegar no hay ninguna señal visual ni sonora')
	await rpPage.locator('#exam-observations-2').fill('Al aterrizar el personaje se frena de golpe')
	await rpPage.locator('#exam-observations-3').fill('En el puente largo no queda claro cuándo termina la plataforma')
	await rpPage.locator('#exam-moment').fill('El salto entre plataformas del nivel 1')
	await rpPage.locator('#exam-ideas-0').fill('Agregar 120 ms de coyote time al salir del borde')
	await rpPage.locator('#exam-ideas-1').fill('Agregar pequeña nube de polvo y sonido corto al despegar')
	await rpPage.locator('#exam-ideas-2').fill('Reducir la gravedad en los primeros frames del salto')
	await rpPage.locator('#exam-choiceReason').fill('Elijo combinar coyote time con una nube pequeña al despegar porque hace que el salto responda justo cuando el jugador espera, sin volver fácil el nivel.')
	await rpPage.locator('#exam-signals-0').fill('Puedo cruzar las plataformas 9 de 10 veces sin caerme en el borde')
	await rpPage.locator('#exam-signals-1').fill('Al saltar aparece una nube breve en los pies y suena el despegue')
	await rpPage.locator('#exam-outOfScope').fill('No voy a agregar enemigos, niveles ni doble salto')
	await rpPage.locator('input[type=file]').setInputFiles([{ name: 'rp-antes.png', mimeType: 'image/png', buffer: rpBeforePng }])
	await rpPage.locator('.exam-drop figure img').first().waitFor()
	await loaded(rpPage.locator('.exam-drop figure img').first())

	// Reload to verify localStorage draft survives before sealing
	await rpPage.reload()
	assert.equal(await rpPage.locator('#exam-moment').inputValue(), 'El salto entre plataformas del nivel 1')
	assert.equal(await rpPage.locator('.exam-drop figure img').count(), 1)
	await loaded(rpPage.locator('.exam-drop figure img').first())
	await shot(rpPage, '01-rp-paso1-formulario', true)

	// Seal Paso 1
	await rpPage.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).click()
	await rpPage.getByTestId('exam-sealed-ficha').waitFor()
	assert.match(await rpPage.getByTestId('exam-sealed-ficha').innerText(), /Ficha sellada a las \d{2}:\d{2}/)

	// Verify server rejects re-sealing Step 1 with 409 and reload keeps it sealed
	const reseal = await sofia.request.put('/api/portal/examen/ficha', { data: { track: 'rp', ficha: { moment: 'Intento de cambio' } } })
	assert.equal(reseal.status(), 409)
	await rpPage.reload()
	await rpPage.getByTestId('exam-sealed-ficha').waitFor()
	assert.equal(await rpPage.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).count(), 0)

	// Test 1-click copy summary for Codex
	await rpPage.getByRole('button', { name: 'Copiar resumen para Codex' }).click()
	await rpPage.getByText('Copiado. Pégalo en tu primer mensaje a Codex.').waitFor()
	const rpCopied = await rpPage.evaluate(() => navigator.clipboard.readText())
	assert(rpCopied.includes('Momento a mejorar:\nEl salto entre plataformas del nivel 1'), rpCopied)
	assert(rpCopied.includes('Qué NO tocar:\nNo voy a agregar enemigos, niveles ni doble salto'), rpCopied)
	await shot(rpPage, '02-rp-paso2-sellado', true)

	// Fill Paso 2 RP
	const fileInputs = rpPage.locator('input[type=file]')
	await fileInputs.nth(0).setInputFiles([{ name: 'rp-primer-mensaje.png', mimeType: 'image/png', buffer: rpPromptPng }])
	await fileInputs.nth(1).setInputFiles([{ name: 'rp-despues.webp', mimeType: 'image/webp', buffer: rpAfterWebp }])
	await rpPage.locator('.exam-drop figure img').nth(1).waitFor()
	for (const img of await rpPage.locator('.exam-drop figure img').all()) await loaded(img)

	const round0 = rpPage.locator('.exam-round').nth(0).locator('input')
	await round0.nth(0).fill('Agrega 120 ms de coyote time al salir del borde')
	await round0.nth(1).fill('Ya cruzo bien, pero si aprieto rápido puedo saltar dos veces')
	await round0.nth(2).fill('Bloqueé el coyote time en cuanto despega')

	const round1 = rpPage.locator('.exam-round').nth(1).locator('input')
	await round1.nth(0).fill('Añade polvo discreto y sonido corto al despegar')
	await round1.nth(1).fill('El polvo tapaba los pies del personaje')
	await round1.nth(2).fill('Bajé el tamaño de las partículas a la mitad')

	await rpPage.getByText('Recuerda subir tu juego empaquetado').waitFor()
	await rpPage.getByRole('button', { name: 'Guardar entrega' }).click()
	await rpPage.getByText('Entrega guardada', { exact: true }).waitFor()
	for (const img of await rpPage.locator('.exam-shot img').all()) await loaded(img)
	await shot(rpPage, '03-rp-entrega-guardada', true)

	// Download RP PDF as student and verify content + embedded images
	const [rpPdfDl] = await Promise.all([rpPage.waitForEvent('download'), rpPage.getByRole('button', { name: 'Descargar PDF' }).click()])
	assert.equal(rpPdfDl.suggestedFilename(), 'examen-rp-sofia-mendez.pdf')
	const rpPdfPath = join(shots, 'examen-rp-sofia-mendez.pdf')
	await rpPdfDl.saveAs(rpPdfPath)
	checkPdf(rpPdfPath, 'pdf-rp-sofia', ['EXAMEN FINAL', 'Sofía Méndez', 'QARP01', 'El salto entre plataformas del nivel 1', 'BITÁCORA DE RONDAS', 'Bloqueé el coyote time'])

	// Confirm Editar entrega only edits Step 2 and keeps Step 1 sealed
	await rpPage.getByRole('button', { name: 'Editar entrega' }).click()
	await rpPage.getByTestId('exam-sealed-ficha').waitFor()
	await rpPage.getByRole('button', { name: 'Cancelar' }).click()
	await rpPage.getByText('Entrega guardada', { exact: true }).waitFor()

	// Confirm /bugs is 100% isolated from /examen
	await rpPage.goto('/bugs')
	await rpPage.getByRole('heading', { name: 'Reporte de bug' }).waitFor()
	assert.equal(await rpPage.locator('#bug-title').inputValue(), '')

	// --- 2. Second RP student seals only Paso 1 (Diego Morales) so Recibidos shows Ficha sellada ---
	const diegoFile = await (await diego.request.post('/api/portal/examen/files', {
		headers: { 'content-type': 'image/png', 'content-length': String(rpBeforePng.length), 'x-file-name': 'diego-antes.png', 'x-exam-slot': 'before' },
		data: rpBeforePng,
	})).json()
	assert.equal((await diego.request.put('/api/portal/examen/ficha', {
		data: {
			track: 'rp',
			ficha: {
				observations: ['La cámara se traba en las esquinas', 'El daño no se distingue', 'Falta pausa al morir', '', ''],
				moment: 'Feedback visual al recibir daño en el jefe',
				ideas: ['Parpadeo breve en el personaje', 'Sacudida corta de cámara', 'Sonido seco de impacto'],
				choiceReason: 'Elijo parpadeo breve con sacudida corta para que se note el golpe sin distraer.',
				signals: ['Al recibir daño el personaje parpadea 2 veces', 'La cámara vibra menos de 150 ms'],
				outOfScope: 'No cambiaré los ataques del jefe',
				before: [diegoFile],
			},
		},
	})).status(), 200)

	// --- 3. Student PA complete flow (Valentina Cruz) ---
	const paPage = await valentina.newPage()
	watch(paPage)
	await paPage.goto('/examen')
	await paPage.getByText('5.º y 7.º · PA y TE').waitFor()

	await paPage.locator('#exam-ticket').fill('XP-42 · Señal clara al equipar objeto en el inventario')
	await paPage.locator('#exam-ideas-0').fill('Destello de 140 ms + borde activo en la ranura')
	await paPage.locator('#exam-ideas-1').fill('Escala rápida al 108% en el ícono equipado')
	await paPage.locator('#exam-ideas-2').fill('Banner temporal en la esquina inferior')
	await paPage.locator('#exam-choiceReason').fill('Elijo borde activo instantáneo con destello corto y audio suave porque comunica el cambio en el mismo punto donde mira el jugador, sin tapar la escena.')
	await paPage.locator('#exam-signals-0').fill('Al equipar se distingue en menos de 100 ms qué ranura está activa')
	await paPage.locator('#exam-signals-1').fill('Cambiar rápido entre 3 ranuras no deja destellos atorados ni rompe el foco de teclado')
	await paPage.locator('#exam-outOfScope').fill('No modificaré el sistema de guardado ni los prefabs de enemigos')
	await paPage.locator('input[type=file]').setInputFiles([{ name: 'pa-antes.png', mimeType: 'image/png', buffer: paBeforePng }])
	await paPage.locator('.exam-drop figure img').first().waitFor()
	await loaded(paPage.locator('.exam-drop figure img').first())
	await shot(paPage, '04-pa-paso1-formulario', true)

	await paPage.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).click()
	await paPage.getByTestId('exam-sealed-ficha').waitFor()

	const paInputs = paPage.locator('input[type=file]')
	await paInputs.nth(0).setInputFiles([{ name: 'pa-primer-mensaje.png', mimeType: 'image/png', buffer: paPromptPng }])
	await paInputs.nth(1).setInputFiles([{ name: 'pa-despues.png', mimeType: 'image/png', buffer: paAfterPng }])
	await paPage.locator('.exam-drop figure img').nth(1).waitFor()
	for (const img of await paPage.locator('.exam-drop figure img').all()) await loaded(img)

	await paPage.locator('#exam-careLine').fill('Eliminé dos Debug.Log que dejaba el prototipo, limpié referencias nulas en el Inspector y verifiqué navegación por teclado con foco visible.')
	await paPage.locator('#exam-prUrl').fill('https://github.com/leosanxyz/demo-unity/pull/42')

	// Test 1-click PA copy buttons
	await paPage.getByRole('button', { name: 'Copiar prompt del revisor' }).click()
	await paPage.getByText('Prompt del revisor copiado.').waitFor()
	const reviewerCopied = await paPage.evaluate(() => navigator.clipboard.readText())
	assert(reviewerCopied.startsWith('Revisa el PR #42 contra este ticket. Dime qué pide el ticket que el PR no cumple y qué cambió que el ticket no pedía.'), reviewerCopied)

	await paPage.getByRole('button', { name: 'Copiar resumen para tu PR' }).click()
	await paPage.getByText('Resumen para tu PR copiado.').waitFor()
	const prSummaryCopied = await paPage.evaluate(() => navigator.clipboard.readText())
	assert(prSummaryCopied.includes('## Decisión') && prSummaryCopied.includes('## Cuidado'), prSummaryCopied)

	await shot(paPage, '05-pa-paso2-formulario', true)
	await paPage.getByRole('button', { name: 'Guardar entrega' }).click()
	await paPage.getByText('Entrega guardada', { exact: true }).waitFor()

	// --- 4. Unassigned student sees track picker ---
	const qaPage = await unassigned.newPage()
	watch(qaPage)
	await qaPage.goto('/examen')
	await qaPage.getByRole('heading', { name: 'Elige tu materia' }).waitFor()
	await shot(qaPage, '06-selector-materia-sin-grupo')

	// --- 5. Teacher (Leo) Recibidos, Modo ciego, full reading, PDF and previews ---
	const desk = await teacher.newPage()
	watch(desk)
	await desk.goto('/examen')
	await desk.getByRole('heading', { name: 'Examen · Recibidos' }).waitFor()

	// RP group list: Entrega lista + Ficha sellada + Sin empezar
	await desk.getByLabel('Grupo', { exact: true }).selectOption(rpGroup.id)
	await desk.locator('.exam-cell[data-status="entrega"]', { hasText: 'Sofía Méndez' }).waitFor()
	await desk.locator('.exam-cell[data-status="ficha"]', { hasText: 'Diego Morales' }).waitFor()
	await desk.locator('.exam-cell[data-status="empty"]', { hasText: 'Mateo Silva' }).waitFor()
	await shot(desk, '07-profesor-recibidos-rp')

	// PA group list: Entrega lista with quick PR link + Sin empezar
	await desk.getByLabel('Grupo', { exact: true }).selectOption(paGroup.id)
	const valCard = desk.locator('.exam-cell[data-status="entrega"]', { hasText: 'Valentina Cruz' })
	await valCard.waitFor()
	assert.equal(await valCard.locator('a.exam-pr-link').getAttribute('href'), 'https://github.com/leosanxyz/demo-unity/pull/42')
	await desk.locator('.exam-cell[data-status="empty"]', { hasText: 'Emilio Vargas' }).waitFor()
	await shot(desk, '08-profesor-recibidos-pa')

	// Open Sofía (RP), test Modo ciego (ONLY Antes & Después), then full view + PDF
	await desk.getByLabel('Grupo', { exact: true }).selectOption(rpGroup.id)
	await desk.locator('.exam-cell__open', { hasText: 'Sofía Méndez' }).click()
	await desk.getByTestId('exam-full-view').waitFor()
	for (const img of await desk.locator('.exam-shot img').all()) await loaded(img)

	await desk.getByRole('button', { name: 'Modo ciego' }).click()
	await desk.getByTestId('exam-blind-view').waitFor()
	const blindText = await desk.getByTestId('exam-blind-view').innerText()
	assert(!blindText.includes('coyote time') && !blindText.includes('Bitácora'), 'blind mode must hide all ficha/entrega text')
	for (const img of await desk.locator('.exam-shot img').all()) await loaded(img)
	await shot(desk, '09-profesor-modo-ciego')

	// Test lightbox zoom inside blind mode
	await desk.locator('.exam-shot').first().click()
	await desk.locator('.exam-zoom img').waitFor()
	await desk.keyboard.press('Escape')

	// Turn off Modo ciego -> full reading view
	await desk.getByRole('button', { name: 'Modo ciego' }).click()
	await desk.getByTestId('exam-full-view').waitFor()
	await shot(desk, '10-profesor-lectura-completa-rp', true)

	// Teacher PDF download
	const [teacherPdfDl] = await Promise.all([desk.waitForEvent('download'), desk.getByRole('button', { name: 'Descargar PDF' }).click()])
	const teacherPdfPath = join(shots, 'examen-profesor-sofia.pdf')
	await teacherPdfDl.saveAs(teacherPdfPath)
	checkPdf(teacherPdfPath, 'pdf-profesor-sofia', ['Sofía Méndez', 'El salto entre plataformas del nivel 1', 'Ronda 1'])

	// Open Valentina (PA) full reading view
	await desk.getByRole('button', { name: 'Volver' }).click()
	await desk.getByLabel('Grupo', { exact: true }).selectOption(paGroup.id)
	await desk.locator('.exam-cell__open', { hasText: 'Valentina Cruz' }).click()
	await desk.getByTestId('exam-full-view').waitFor()
	for (const img of await desk.locator('.exam-shot img').all()) await loaded(img)
	await shot(desk, '11-profesor-lectura-completa-pa', true)

	// Teacher preview routes /examen/vista/rp and /examen/vista/pa
	await desk.goto('/examen/vista/rp')
	await desk.locator('#exam-moment').waitFor()
	await shot(desk, '12-profesor-vista-previa-rp', true)
	await desk.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).click()
	await desk.locator('#exam-rounds-0').waitFor()
	await desk.getByRole('button', { name: 'Volver al Paso 1' }).click()
	await desk.locator('#exam-moment').waitFor()

	await desk.goto('/examen/vista/pa')
	await desk.locator('#exam-ticket').waitFor()
	await shot(desk, '13-profesor-vista-previa-pa', true)
	await desk.getByRole('button', { name: 'Sellar ficha y abrir Paso 2' }).click()
	await desk.locator('#exam-prUrl').waitFor()
	await desk.getByRole('button', { name: 'Guardar entrega' }).click()
	await desk.getByText('Solo vista previa (sin guardar).').waitFor()

	assert.deepEqual(errors, [])
	console.log(`Examen QA smoke passed! Captures and PDFs saved in ${shots}`)
} finally {
	await browser.close()
}
