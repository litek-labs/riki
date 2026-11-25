import { defineComarkPlugin } from '@comark/nuxt/parse'
import { tagMatches } from '#shared/utils/tag'

type MarkdownNode =
	| string
	| [string, Record<string, unknown>, ...MarkdownNode[]]
	| [null, Record<string, unknown>, string]

const skipTags = new Set(['a', 'code', 'pre'])

function splitTagText(text: string): MarkdownNode[] {
	const parts: MarkdownNode[] = []
	let last = 0
	for (const match of tagMatches(text)) {
		if (match.index > last) parts.push(text.slice(last, match.index))
		parts.push(['hashtag', { label: match.name }])
		last = match.index + match.name.length + 1
	}
	if (last < text.length) parts.push(text.slice(last))
	return parts.length ? parts : [text]
}

function transformTags(nodes: MarkdownNode[], skip = false): MarkdownNode[] {
	return nodes.flatMap((node) => {
		if (typeof node === 'string') return skip ? [node] : splitTagText(node)
		if (typeof node[0] !== 'string') return [node]
		const [tag, attrs, ...children] = node
		return [[tag, attrs, ...transformTags(children, skip || skipTags.has(tag))]]
	})
}

export const tagPlugin = defineComarkPlugin(() => ({
	name: 'note-tags',
	post(state) {
		state.tree.nodes = transformTags(state.tree.nodes)
	},
}))()
