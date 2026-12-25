import { describe, expect, it } from 'vitest'
import { makeParticles, particleAt } from './emojiRain'

describe('the emoji rain', () => {
	const particles = makeParticles('una-respuesta'), floor = 900

	it('is the same on every screen for the same answer', () => {
		expect(makeParticles('una-respuesta')).toEqual(particles)
		expect(makeParticles('otra-respuesta')).not.toEqual(particles)
		expect(particles.filter((particle) => particle.emoji !== null)).toHaveLength(36)
	})

	it('waits above the edge, falls, bounces and rests on its pile', () => {
		for (const particle of particles) {
			const fall = floor + 120 - particle.rest, at = (part: number) => particleAt(particle, fall, particle.delay + particle.duration * part)
			expect(particleAt(particle, fall, 0).y).toBeCloseTo(0)
			expect(at(.4).x).toBeCloseTo(particle.drift * .6)
			expect(at(.5).y).toBeCloseTo(fall * .45)
			expect(at(.86).y).toBeCloseTo(fall - 14)
			const end = particleAt(particle, fall, 1760)
			expect([end.x, end.y, end.angle]).toEqual([0, fall, particle.spin].map((value) => expect.closeTo(value)))
		}
	})
})
