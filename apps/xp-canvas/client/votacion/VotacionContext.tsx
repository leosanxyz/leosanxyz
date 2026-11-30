import { createContext, useContext } from 'react'
import type { MyVote, VotacionShape, VoteChoice } from '../../shared/votacionShape'

export const VotacionContext = createContext<{
	isTeacher: boolean
	/** Solo con el portal y la conexión activa se puede votar o revelar. */
	enabled: boolean
	/** El voto de este alumno en cada votación, según el servidor. */
	mine: Record<string, MyVote>
	vote: (shape: VotacionShape, choice: VoteChoice) => Promise<void>
	reveal: (shape: VotacionShape) => Promise<void>
}>({ isTeacher: false, enabled: false, mine: {}, vote: async () => {}, reveal: async () => {} })
export const useVotacion = () => useContext(VotacionContext)
