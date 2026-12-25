// The emoji rain for a right answer, on one canvas: as 144 animated elements it froze slow computers for half a second.

const EMOJIS = ['🥳', '⭐', '🎉']
const COLORS = ['#ffcf40', '#ff699d', '#54cde2', '#a58aff', '#74d99a', '#ff935b']
const COUNT = 144, EMOJI_MAX = 78 + 36
// Every particle starts above the top edge and lands on the floor.
const START = -120

/** The fall and its two small bounces: when, sideways drift, how much of the fall, px off the floor, how much of the spin, extra degrees. */
const FALL = [
	[0, 0, 0, 0, 0, 0],
	[.2, -.3, .07, 0, .2, 0],
	[.4, .6, .28, 0, .4, 0],
	[.6, -.2, .62, 0, .6, 0],
	[.76, 0, 1, 0, 1, 0],
	[.86, 0, 1, -14, 1, 8],
	[.94, 0, 1, 0, 1, 0],
	[.97, 0, 1, -3, 1, 0],
	[1, 0, 1, 0, 1, 0],
] as const

// Each column gets successive resting heights so the paper and emojis collect above the floor.
export function makeParticles(id: string) {
	let seed = [...id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 1)
	const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
	const columns = Array<number>(24).fill(0)
	return Array.from({ length: COUNT }, (_, index) => {
		const emoji = index % 4 === 0 ? (index / 4) % 3 : null
		const size = emoji !== null ? 78 + random() * 36 : 16 + random() * 14
		const column = Math.floor(random() * columns.length)
		const pile = columns[column]
		columns[column] += emoji !== null ? size * .55 : size * .45
		return {
			emoji, size, height: emoji !== null ? size : size * .5, color: COLORS[index % COLORS.length], round: index % 3 === 0,
			left: (column + .2 + random() * .6) / columns.length,
			rest: size + pile,
			drift: (random() - .5) * 50,
			spin: (random() - .5) * (emoji !== null ? 80 : 640),
			duration: 950 + random() * 550,
			delay: random() * 260,
		}
	})
}
type Particle = ReturnType<typeof makeParticles>[number]
const LENGTH = 1500 + 260

/** Where a particle is `time` ms after the rain starts, from its place above the top edge. `fall` is how far down it lands. */
export function particleAt(particle: Particle, fall: number, time: number) {
	const progress = Math.min(1, Math.max(0, (time - particle.delay) / particle.duration))
	const next = Math.max(1, FALL.findIndex(([at]) => at >= progress)), from = FALL[next - 1], to = FALL[next]
	const part = (progress - from[0]) / (to[0] - from[0]), mix = (index: number) => from[index] + (to[index] - from[index]) * part
	return { x: particle.drift * mix(1), y: fall * mix(2) + mix(3), angle: particle.spin * mix(4) + mix(5) }
}

/** The three emojis at their largest, each in the middle of a square twice its size: the glyph can be wider than its box. */
function emojiSprites(font: string, ratio: number) {
	return EMOJIS.map((emoji) => {
		const sprite = document.createElement('canvas'), context = sprite.getContext('2d')
		sprite.width = sprite.height = Math.ceil(EMOJI_MAX * 2 * ratio)
		if (!context) return sprite
		context.scale(ratio, ratio)
		context.font = `${EMOJI_MAX}px ${font}`
		const { width, fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText(emoji)
		// Where the same glyph lands in a box of its size with `line-height: 1`: centred, or from the left when it does not fit.
		context.fillText(emoji, EMOJI_MAX / 2 + Math.max(0, (EMOJI_MAX - width) / 2), EMOJI_MAX / 2 + (EMOJI_MAX - up - down) / 2 + up)
		return sprite
	})
}

/** Plays the rain once on a canvas and leaves the pile there. Returns how to stop it. */
export function playEmojiRain(canvas: HTMLCanvasElement, id: string, height?: number) {
	const context = canvas.getContext('2d')
	if (!context) return
	const { clientWidth, clientHeight } = canvas, ratio = window.devicePixelRatio || 1, floor = height ?? clientHeight
	canvas.width = Math.round(clientWidth * ratio); canvas.height = Math.round(clientHeight * ratio)
	const particles = makeParticles(id), sprites = emojiSprites(getComputedStyle(canvas).fontFamily, ratio)
	// An empty animation is the clock, so the rain keeps the page's animation time.
	const clock = canvas.animate(null, LENGTH)
	let frame = 0
	const draw = () => {
		const time = clock.playState === 'finished' ? LENGTH : Number(clock.currentTime ?? 0)
		context.setTransform(1, 0, 0, 1, 0, 0)
		context.clearRect(0, 0, canvas.width, canvas.height)
		for (const particle of particles) {
			const { size, height, emoji } = particle, at = particleAt(particle, floor - START - particle.rest, time)
			context.setTransform(ratio, 0, 0, ratio, (particle.left * clientWidth + at.x + size / 2) * ratio, (START + at.y + height / 2) * ratio)
			context.rotate(at.angle * Math.PI / 180)
			if (emoji !== null) { context.drawImage(sprites[emoji], -size, -size, size * 2, size * 2); continue }
			context.fillStyle = particle.color
			context.beginPath()
			if (particle.round) context.ellipse(0, 0, size / 2, height / 2, 0, 0, Math.PI * 2)
			else context.roundRect(-size / 2, -height / 2, size, height, 2)
			context.fill()
		}
		if (time < LENGTH) frame = requestAnimationFrame(draw)
	}
	draw()
	return () => { cancelAnimationFrame(frame); clock.cancel() }
}
