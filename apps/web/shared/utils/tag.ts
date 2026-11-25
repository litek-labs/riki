import { MarkdownExit } from 'markdown-exit'
import type { Token } from 'markdown-exit'

const tagNameSource = '[\\p{L}\\p{N}_-]+(?:/[\\p{L}\\p{N}_-]+)*'
const tagBoundarySource = '(?<![\\p{L}\\p{N}_/#\\\\&=\\u200D])'
const tagPattern = new RegExp(`${tagBoundarySource}#(${tagNameSource})`, 'gu')
const tagAtPattern = new RegExp(`^#(${tagNameSource})`, 'u')
const tagStartPattern = new RegExp(`${tagBoundarySource}(?=#${tagNameSource})`, 'u')
const tagParser = new MarkdownExit()

export const tagNamePattern = new RegExp(`^${tagNameSource}$`, 'u')

export interface TagMatch {
	index: number
	name: string
}

export function normalizeTagName(value: string): string | null {
	const name = value.trim().replace(/^#+/, '').replace(/\/+$/, '')
	return tagNamePattern.test(name) ? name : null
}

export function tagMatches(text: string): TagMatch[] {
	const matches: TagMatch[] = []
	for (const match of text.matchAll(tagPattern)) {
		const name = match[1]
		if (name) matches.push({ index: match.index, name })
	}
	return matches
}

export function matchTagAt(text: string): { name: string; length: number } | null {
	const name = tagAtPattern.exec(text)?.[1]
	return name ? { name, length: name.length + 1 } : null
}

export function nextTagIndex(text: string): number {
	return text.search(tagStartPattern)
}

export function extractTagNames(markdown: string): string[] {
	const names = new Map<string, string>()
	collectTagNames(tagParser.parse(markdown), names, 0)
	return [...names.values()]
}

function collectTagNames(tokens: Token[], names: Map<string, string>, linkDepth: number) {
	for (const token of tokens) {
		if (token.type === 'link_open') {
			linkDepth += 1
			continue
		}
		if (token.type === 'link_close') {
			linkDepth = Math.max(0, linkDepth - 1)
			continue
		}
		if (linkDepth === 0 && token.type === 'text') {
			for (const { name } of tagMatches(token.content)) {
				const key = name.toLowerCase()
				if (!names.has(key)) names.set(key, name)
			}
		}
		if (token.type !== 'image' && token.children?.length) {
			collectTagNames(token.children, names, linkDepth)
		}
	}
}
