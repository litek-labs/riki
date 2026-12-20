import type { NoteTextBlock } from '#server/types/embeddings'

export const CHUNKER_VERSION = 'chunk-v1'
export const CHUNK_TARGET_TOKENS = 400
export const CHUNK_MAX_TOKENS = 500
export const CHUNK_OVERLAP_RATIO = 0.15

interface Unit {
	headingPath: string[]
	text: string
	tokens: number
}

interface NoteTextChunk {
	index: number
	text: string
}

function isCjk(code: number): boolean {
	return (
		(code >= 0x2e80 && code <= 0x9fff) ||
		(code >= 0xac00 && code <= 0xd7af) ||
		(code >= 0xf900 && code <= 0xfaff) ||
		(code >= 0xff00 && code <= 0xffef) ||
		(code >= 0x20000 && code <= 0x2fa1f)
	)
}

// Conservative chars-per-token estimate: CJK counts as one token per char,
// everything else as four chars per token. Overestimating truncates safely.
export function estimateTokens(text: string): number {
	let cjk = 0
	let other = 0
	for (const char of text) {
		const code = char.codePointAt(0)!
		if (isCjk(code)) cjk += 1
		else if (!/\s/.test(char)) other += 1
	}
	return cjk + Math.ceil(other / 4)
}

function splitText(text: string, maxTokens: number): string[] {
	if (estimateTokens(text) <= maxTokens) return [text]
	for (const separator of ['\n\n', '\n', '。', '！', '？', '. ', '! ', '? ', '; ', '；', ' ']) {
		const parts = text.split(separator)
		if (parts.length < 2) continue
		const out: string[] = []
		let buffer = ''
		for (const part of parts) {
			const candidate = buffer ? `${buffer}${separator}${part}` : part
			if (estimateTokens(candidate) <= maxTokens) {
				buffer = candidate
				continue
			}
			if (buffer.trim()) out.push(buffer)
			buffer = ''
			if (estimateTokens(part) > maxTokens) out.push(...splitText(part, maxTokens))
			else buffer = part
		}
		if (buffer.trim()) out.push(buffer)
		if (out.length) return out
	}
	const out: string[] = []
	const window = Math.max(1, maxTokens)
	for (let start = 0; start < text.length; start += window) {
		const slice = text.slice(start, start + window)
		if (slice.trim()) out.push(slice)
	}
	return out
}

function headingPrefix(headingPath: string[], maxTokens: number): { text: string; tokens: number } {
	const text = headingPath.join(' > ')
	if (!text) return { text, tokens: 0 }
	const tokens = estimateTokens(text) + 1
	return tokens < maxTokens ? { text, tokens } : { text: '', tokens: 0 }
}

function bodyLimitFor(headingPath: string[], maxTokens: number): number {
	return Math.max(1, maxTokens - headingPrefix(headingPath, maxTokens).tokens)
}

function unitsForBlock(block: NoteTextBlock, maxTokens: number): Unit[] {
	return splitText(block.text, bodyLimitFor(block.headingPath, maxTokens)).map((text) => ({
		headingPath: block.headingPath,
		text,
		tokens: estimateTokens(text),
	}))
}

function sameSection(a: Unit, b: Unit): boolean {
	return a.headingPath.join('\n') === b.headingPath.join('\n')
}

export function chunkNoteBlocks(blocks: NoteTextBlock[], maxInputTokens: number): NoteTextChunk[] {
	const maxTokens = Math.max(1, Math.min(CHUNK_MAX_TOKENS, Math.floor(maxInputTokens)))
	// Heading blocks are already carried in the heading path of what follows, so
	// keeping them as separate units would emit a one-line chunk per heading.
	const contentBlocks = blocks.filter((block) => block.kind !== 'heading')
	const units = (contentBlocks.length ? contentBlocks : blocks).flatMap((block) =>
		unitsForBlock(block, maxTokens),
	)
	const chunks: NoteTextChunk[] = []
	let current: Unit[] = []
	let currentTokens = 0

	const emit = (overlap: boolean) => {
		if (!current.length) return
		const heading = headingPrefix(current[0]!.headingPath, maxTokens)
		const body = current.map((unit) => unit.text).join('\n')
		const text = heading.text ? `${heading.text}\n${body}` : body
		chunks.push({
			index: chunks.length,
			text,
		})
		const tail: Unit[] = []
		let tailTokens = 0
		if (overlap) {
			const bodyLimit = Math.max(1, maxTokens - heading.tokens)
			const overlapTokens = Math.floor(
				Math.min(CHUNK_TARGET_TOKENS, bodyLimit) * CHUNK_OVERLAP_RATIO,
			)
			for (let i = current.length - 1; i >= 0; i--) {
				const unit = current[i]!
				if (tailTokens + unit.tokens > overlapTokens) break
				tail.unshift(unit)
				tailTokens += unit.tokens
			}
			if (tail.length === current.length) {
				tail.length = 0
				tailTokens = 0
			}
		}
		current = tail
		currentTokens = tailTokens
	}

	for (const unit of units) {
		if (current.length && !sameSection(current[0]!, unit)) emit(false)
		const limit = bodyLimitFor(unit.headingPath, maxTokens)
		if (current.length && currentTokens + unit.tokens > limit) emit(true)
		if (currentTokens + unit.tokens > limit) {
			current = []
			currentTokens = 0
		}
		current.push(unit)
		currentTokens += unit.tokens
	}
	emit(false)
	return chunks
}
