import type { noteEmbeddingState } from '#server/db/schemas'

export interface NoteTextBlock {
	kind: 'heading' | 'text' | 'list' | 'quote' | 'code' | 'table'
	headingPath: string[]
	text: string
}

export interface EmbeddingProvider {
	id: string
	model: string
	dimensions: number | null
	maxInputTokens: number
	maxBatchSize: number
	embedDocuments(texts: string[]): Promise<number[][]>
	embedQuery(text: string): Promise<number[]>
}

export type EmbeddingTask = typeof noteEmbeddingState.$inferSelect

export type EmbeddingTaskOutcome =
	| 'indexed'
	| 'pending'
	| 'retrying'
	| 'failed'
	| 'removed'
	| 'skipped'
