import type { NoteTextBlock } from '#server/types/embeddings'
import type { Token } from 'markdown-exit'
import { MarkdownExit } from 'markdown-exit'

const markdown = new MarkdownExit()

function stripHtml(value: string): string {
	return value
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

function imageLabel(token: Token): string {
	const src = token.attrGet('src') ?? ''
	const filename = src.split(/[?#]/)[0]?.split('/').pop() ?? ''
	let decoded = filename
	try {
		decoded = decodeURIComponent(filename)
	} catch {
		decoded = filename
	}
	return token.content.trim() || decoded
}

function inlineText(token: Token): string {
	let out = ''
	for (const child of token.children ?? []) {
		switch (child.type) {
			case 'text':
			case 'code_inline':
				out += child.content
				break
			case 'image':
				out += ` ${imageLabel(child)} `
				break
			case 'softbreak':
			case 'hardbreak':
				out += ' '
				break
			case 'html_inline':
				out += ` ${stripHtml(child.content)} `
				break
			default:
				break
		}
	}
	return out.replace(/\s+/g, ' ').trim()
}

export function normalizeNoteMarkdown(content: string): NoteTextBlock[] {
	const tokens = markdown.parse(content)
	const blocks: NoteTextBlock[] = []
	const headings: { level: number; text: string }[] = []
	let headingLevel = 0
	let listDepth = 0
	let quoteDepth = 0
	let tableDepth = 0

	const headingPath = () => headings.map((heading) => heading.text)

	for (const token of tokens) {
		switch (token.type) {
			case 'heading_open':
				headingLevel = Number(token.tag.slice(1)) || 1
				continue
			case 'heading_close':
				headingLevel = 0
				continue
			case 'bullet_list_open':
			case 'ordered_list_open':
				listDepth += 1
				continue
			case 'bullet_list_close':
			case 'ordered_list_close':
				listDepth = Math.max(0, listDepth - 1)
				continue
			case 'blockquote_open':
				quoteDepth += 1
				continue
			case 'blockquote_close':
				quoteDepth = Math.max(0, quoteDepth - 1)
				continue
			case 'table_open':
				tableDepth += 1
				continue
			case 'table_close':
				tableDepth = Math.max(0, tableDepth - 1)
				continue
			case 'fence':
			case 'code_block': {
				const text = token.content
					.split('\n')
					.map((line) => line.trimEnd())
					.join('\n')
					.trim()
				if (text) blocks.push({ kind: 'code', headingPath: headingPath(), text })
				continue
			}
			case 'html_block': {
				const text = stripHtml(token.content)
				if (text) blocks.push({ kind: 'text', headingPath: headingPath(), text })
				continue
			}
			case 'inline': {
				const text = inlineText(token)
				if (!text) continue
				const kind: NoteTextBlock['kind'] = headingLevel
					? 'heading'
					: listDepth
						? 'list'
						: quoteDepth
							? 'quote'
							: tableDepth
								? 'table'
								: 'text'
				blocks.push({ kind, headingPath: headingPath(), text })
				if (headingLevel) {
					while (headings.length && headings[headings.length - 1]!.level >= headingLevel) {
						headings.pop()
					}
					headings.push({ level: headingLevel, text })
				}
				continue
			}
			default:
				continue
		}
	}

	return blocks
}

function hex(digest: ArrayBuffer): string {
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function noteBlocksHash(blocks: NoteTextBlock[]): Promise<string> {
	const canonical = JSON.stringify(
		blocks.map((block) => [block.kind, block.headingPath, block.text]),
	)
	const bytes = new TextEncoder().encode(canonical)
	return hex(await crypto.subtle.digest('SHA-256', bytes))
}

export async function noteContentHash(content: string): Promise<string> {
	return noteBlocksHash(normalizeNoteMarkdown(content))
}
