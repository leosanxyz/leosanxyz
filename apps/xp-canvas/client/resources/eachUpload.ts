import { fileKind, getFileMime } from '../../shared/resources'

/** Four at a time, so many small files don't wait for each other's round trips. Videos go one by one: the iPad decodes a single one well. */
export async function eachUpload(files: File[], upload: (file: File) => Promise<void>) {
	const isVideo = (file: File) => fileKind(getFileMime(file)) === 'video'
	const inTurns = async (queue: Iterator<File>) => { for (let next = queue.next(); !next.done; next = queue.next()) await upload(next.value) }
	const others = files.filter((file) => !isVideo(file)).values()
	await Promise.all([1, 2, 3, 4].map(() => inTurns(others)))
	await inTurns(files.filter(isVideo).values())
}
