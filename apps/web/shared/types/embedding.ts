export const embeddingState = {
	pending: 'pending',
	processing: 'processing',
	indexed: 'indexed',
	failed: 'failed',
} as const
export type EmbeddingState = (typeof embeddingState)[keyof typeof embeddingState]
export const embeddingStateValues = Object.values(embeddingState) as [
	EmbeddingState,
	...EmbeddingState[],
]
