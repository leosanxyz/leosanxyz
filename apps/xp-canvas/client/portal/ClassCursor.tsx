import { createUserId, DefaultCursor, useEditor, useValue, type TLCursorProps } from 'tldraw'
import { isCrowded } from './watchingPresence'

const TEACHER = createUserId('teacher')

/** In a crowd students send fewer positions than the teacher, so their cursors take longer to glide between them. */
export function ClassCursor(props: TLCursorProps) {
	const editor = useEditor()
	const slow = useValue('crowded', () => isCrowded(editor.store), [editor]) && props.userId !== TEACHER
	return <DefaultCursor {...props} className={slow ? `${props.className} student-cursor` : props.className} />
}
