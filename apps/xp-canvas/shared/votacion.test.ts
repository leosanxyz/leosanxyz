import { describe, expect, it } from 'vitest'
import { newRound, openVote, parseVotacionCommand, tally, verdict, votacionShapeProps, voteProblem, votesText } from './votacionShape'
import { parseQuestionCommand } from './questionShape'

describe('votación', () => {
	it('acepta solo votos por «pasa» o «regresa» atados a una ronda', () => {
		expect(parseVotacionCommand({ action: 'vote', shapeId: 'shape:v', round: 'r1', choice: 'pass' })).toEqual({ action: 'vote', shapeId: 'shape:v', round: 'r1', choice: 'pass' })
		expect(parseQuestionCommand({ action: 'vote', shapeId: 'shape:v', round: 'r1', choice: 'back' })).toEqual({ action: 'vote', shapeId: 'shape:v', round: 'r1', choice: 'back' })
		expect(parseQuestionCommand({ action: 'vote-reveal', shapeId: 'shape:v' })).toEqual({ action: 'vote-reveal', shapeId: 'shape:v' })
		for (const wrong of [{ choice: 'tie' }, { choice: 1 }, { round: '' }, { round: 'x'.repeat(101) }, { shapeId: 'v' }]) {
			expect(() => parseQuestionCommand({ action: 'vote', shapeId: 'shape:v', round: 'r1', choice: 'pass', ...wrong })).toThrow()
		}
	})

	it('gana la opción con estrictamente más votos; lo demás es empate', () => {
		expect(verdict({ pass: 3, back: 2 })).toBe('pass')
		expect(verdict({ pass: 1, back: 4 })).toBe('back')
		expect(verdict({ pass: 2, back: 2 })).toBe('tie')
		expect(verdict({ pass: 0, back: 0 })).toBe('tie')
	})

	it('cuenta un voto por fila y separa las opciones', () => {
		expect(tally([])).toEqual({ votes: 0, pass: 0, back: 0 })
		expect(tally([{ choice: 'pass' }, { choice: 'back' }, { choice: 'pass' }])).toEqual({ votes: 3, pass: 2, back: 1 })
	})

	it('solo recibe votos abierta y en la ronda actual', () => {
		expect(voteProblem({ status: 'open', round: 'r1' }, 'r1')).toBeNull()
		expect(voteProblem({ status: 'idle', round: 'r1' }, 'r1')).toMatch(/no abre/)
		expect(voteProblem({ status: 'revealed', round: 'r1' }, 'r1')).toMatch(/cerró/)
		expect(voteProblem({ status: 'open', round: 'r2' }, 'r1')).toMatch(/otra ronda/)
	})

	it('abre sin conteos por opción y una nueva ronda empieza en cero', () => {
		expect(openVote()).toEqual({ status: 'open', pass: 0, back: 0 })
		expect(newRound('r2')).toEqual({ status: 'idle', round: 'r2', label: '', votes: 0, pass: 0, back: 0 })
	})

	it('valida el título, la etiqueta y los conteos', () => {
		expect(votacionShapeProps.title.validate('')).toBe('')
		expect(() => votacionShapeProps.title.validate('x'.repeat(61))).toThrow()
		expect(() => votacionShapeProps.label.validate('x'.repeat(41))).toThrow()
		expect(() => votacionShapeProps.round.validate('')).toThrow()
		expect(() => votacionShapeProps.votes.validate(-1)).toThrow()
		expect(() => votacionShapeProps.status.validate('closed')).toThrow()
		expect(votesText(1)).toBe('1 voto')
		expect(votesText(0)).toBe('0 votos')
	})
})
