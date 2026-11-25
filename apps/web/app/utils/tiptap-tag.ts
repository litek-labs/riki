import Mention from '@tiptap/extension-mention'
import { matchTagAt, nextTagIndex } from '#shared/utils/tag'
import { tagChip } from '~/theme/ui'

interface TagRenderContext {
	previousNode?: unknown
}

function needsSpace(context?: TagRenderContext): boolean {
	const prev = context?.previousNode
	if (!prev || typeof prev !== 'object') return false
	if ((prev as { type?: unknown }).type !== 'text') return true

	const text = (prev as { text?: unknown }).text
	const last = typeof text === 'string' ? text.slice(-1) : ''

	return !!last && !' \t\n*_['.includes(last)
}

function tokenizeTag(src: string) {
	const matched = matchTagAt(src)
	if (!matched) return undefined

	return {
		type: 'mention',
		raw: `#${matched.name}`,
		content: '',
		attributes: { label: matched.name },
	}
}

function renderTag(
	node: { attrs?: Record<string, unknown> },
	_helpers: unknown,
	context?: TagRenderContext,
): string {
	const label = typeof node.attrs?.label === 'string' ? node.attrs.label : ''
	const prefix = needsSpace(context) ? ' ' : ''

	return `${prefix}#${label}`
}

function chipClass(label: unknown) {
	const name = typeof label === 'string' ? label.trim().toLowerCase() : ''
	const store = useTagStore()
	const deleted =
		Boolean(name) && store.loaded && !store.tags.some((tag) => tag.name.toLowerCase() === name)
	return tagChip({ state: deleted ? 'deleted' : 'active' })
}

export const tagMention = Mention.extend({
	markdownTokenizer: {
		name: 'mention',
		level: 'inline',
		start: nextTagIndex,
		tokenize: tokenizeTag,
	},
	parseMarkdown: (token: any, h: any) =>
		h.createNode('mention', { mentionSuggestionChar: '#', ...token.attributes }),
	renderMarkdown: renderTag,
}).configure({
	HTMLAttributes: { class: tagChip() },
	renderText: ({ node }) => `#${node.attrs.label ?? ''}`,
	renderHTML: ({ options, node }) => {
		const text = `#${node.attrs.label ?? ''}`
		return [
			'span',
			{ 'data-type': 'mention', ...options.HTMLAttributes, class: chipClass(node.attrs.label) },
			text,
		]
	},
})
