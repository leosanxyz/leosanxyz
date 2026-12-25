import { describe, expect, it } from 'vitest'
import { eachUpload } from './eachUpload'

const file = (name: string) => new File(['x'], name)

describe('eachUpload', () => {
	it('sends every file once, four at a time, and videos alone at the end', async () => {
		const files = [file('0.mp4'), ...Array.from({ length: 9 }, (_, index) => file(`${index + 1}.png`)), file('10.mov')]
		const sent: string[] = [], together: number[] = []
		let open = 0
		await eachUpload(files, async ({ name }) => {
			together.push(++open)
			await new Promise((resolve) => setTimeout(resolve, 1 + Number.parseInt(name) % 3))
			sent.push(name); open--
		})
		expect([...sent].sort()).toEqual(files.map(({ name }) => name).sort())
		expect(Math.max(...together)).toBe(4)
		expect(sent.slice(-2)).toEqual(['0.mp4', '10.mov'])
		expect(together.slice(-2)).toEqual([1, 1])
	})
})
