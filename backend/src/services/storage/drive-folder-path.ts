/** Case-insensitive folder name, ignoring surrounding spaces. */
export function sameFolderName(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/**
 * Drop a leading segment that is the configured Drive folder’s own name.
 * `trips/2018/day` with root `trips` becomes `2018/day`.
 * Returns null when the first segment is a different folder.
 */
export function pathWithoutRootName(folderPath: string, rootName: string): string | null {
	const root = rootName.trim()
	if (!root) return null
	const parts = folderPath.split('/').filter(Boolean)
	if (parts.length < 2) return null
	if (!sameFolderName(parts[0], root)) return null
	return parts.slice(1).join('/')
}

export function pickChildFolder<T extends { name: string }>(children: T[], wanted: string): T | null {
	const exact = children.find((child) => child.name === wanted)
	if (exact) return exact
	const trimmedWanted = wanted.trim()
	const trimmed = children.find((child) => child.name.trim() === trimmedWanted)
	if (trimmed) return trimmed
	const folded = trimmedWanted.toLowerCase()
	return children.find((child) => child.name.trim().toLowerCase() === folded) ?? null
}

export function missingDriveFolderMessage(input: {
	rootName: string
	foundPath: string
	missingName: string
	leafName: string
	siblings: string[]
	suggestions: string[]
}): string {
	const rootLabel = input.rootName.trim() || 'the configured Drive folder'
	const where = input.foundPath ? `"${rootLabel}/${input.foundPath}"` : `"${rootLabel}"`
	const shown = input.siblings.slice(0, 12)
	const extra = input.siblings.length - shown.length
	const siblingSentence = shown.length === 0
		? 'That folder has no subfolders.'
		: extra > 0
			? `Folders there: ${shown.join(', ')}, and ${extra} more.`
			: `Folders there: ${shown.join(', ')}.`
	let text = `No folder "${input.missingName}" inside ${where}. ${siblingSentence}`
	if (input.suggestions.length === 1) {
		text += ` A folder named "${input.leafName}" is at ${input.suggestions[0]}.`
	} else if (input.suggestions.length > 1) {
		text += ` Folders named "${input.leafName}" are at ${input.suggestions.join('; ')}.`
	}
	text += ' Enter the path inside the folder set in Admin → Storage.'
	return text
}
