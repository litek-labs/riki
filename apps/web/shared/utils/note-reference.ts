const notePathPrefix = '/note/'

export function noteReferenceHref(id: string): string {
	return `${notePathPrefix}${encodeURIComponent(id)}`
}

export function noteReferenceIdFromHref(href: string | undefined): string | null {
	if (!href) return null
	const path = href.split(/[?#]/, 1)[0]
	if (!path?.startsWith(notePathPrefix)) return null
	const encoded = path.slice(notePathPrefix.length)
	if (!encoded || encoded.includes('/') || encoded.includes('\\')) return null
	let id: string
	try {
		id = decodeURIComponent(encoded)
	} catch {
		return null
	}
	if (!id || id.length > 64 || id === '.' || id === '..') return null
	if (id.includes('/') || id.includes('\\')) return null
	return id
}
