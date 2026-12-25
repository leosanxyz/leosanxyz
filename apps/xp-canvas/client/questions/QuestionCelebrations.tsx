import { useEffect, useRef } from 'react'
import type { QuestionFeedback } from '../../shared/questionShape'
import { playEmojiRain } from './emojiRain'
import './questions.css'

/** The fullscreen emoji rain for a right answer; the shop review rains inside a panel of `height` px. */
export function Celebration({ id, height, leaving = false }: { id: string; height?: number; leaving?: boolean }) {
	const rain = useRef<HTMLCanvasElement>(null)
	useEffect(() => {
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
		return playEmojiRain(rain.current!, id, height)
	}, [id, height])
	return <div className="question-celebration" data-celebration-id={id} data-leaving={leaving || undefined} aria-hidden="true">
		<canvas ref={rain} className="question-celebration__rain" />
		<span className="question-celebration__reduced">🥳 ⭐ 🎉</span>
	</div>
}

export function QuestionCelebrations({ feedback }: { feedback: QuestionFeedback[] }) {
	return <>{feedback.filter((event) => event.correct).slice(-3).map((event) => <Celebration key={event.id} id={event.id} />)}</>
}
