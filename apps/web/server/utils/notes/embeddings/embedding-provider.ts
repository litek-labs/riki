import type { EmbeddingProvider } from '#server/types/embeddings'
import { useRuntimeConfig } from 'nuxt/server'

type EmbeddingErrorCode =
	| 'timeout'
	| 'rate_limited'
	| 'server_error'
	| 'invalid_input'
	| 'unauthorized'
	| 'bad_response'

export class EmbeddingProviderError extends Error {
	readonly code: EmbeddingErrorCode
	readonly retryable: boolean

	constructor(code: EmbeddingErrorCode, retryable: boolean) {
		super(code)
		this.name = 'EmbeddingProviderError'
		this.code = code
		this.retryable = retryable
	}
}

type EmbeddingConfig = ReturnType<typeof useRuntimeConfig>['embedding']

function validateVector(value: unknown, expected: number | null): number[] {
	if (!Array.isArray(value) || value.length === 0) {
		throw new EmbeddingProviderError('bad_response', false)
	}
	const vector = value.map(Number)
	if (!vector.every((item) => Number.isFinite(item))) {
		throw new EmbeddingProviderError('bad_response', false)
	}
	if (expected !== null && vector.length !== expected) {
		throw new EmbeddingProviderError('bad_response', false)
	}
	return vector
}

async function postJson(
	url: string,
	body: unknown,
	headers: Record<string, string>,
	timeoutMs: number,
): Promise<unknown> {
	let response: Response
	try {
		response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json', ...headers },
			body: JSON.stringify(body),
			redirect: 'manual',
			signal: AbortSignal.timeout(timeoutMs),
		})
	} catch (error) {
		const name = error instanceof Error ? error.name : ''
		throw new EmbeddingProviderError(name === 'TimeoutError' ? 'timeout' : 'server_error', true)
	}
	if (response.status === 429) throw new EmbeddingProviderError('rate_limited', true)
	if (response.status === 401 || response.status === 403) {
		throw new EmbeddingProviderError('unauthorized', false)
	}
	if (response.status === 408 || response.status === 504) {
		throw new EmbeddingProviderError('timeout', true)
	}
	if (response.status >= 500) throw new EmbeddingProviderError('server_error', true)
	if (!response.ok) throw new EmbeddingProviderError('invalid_input', false)
	try {
		return await response.json()
	} catch {
		throw new EmbeddingProviderError('bad_response', false)
	}
}

function openAiCompatibleProvider(config: EmbeddingConfig): EmbeddingProvider {
	const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
	const expected = config.dimensions || null

	async function embed(texts: string[], prefix: string): Promise<number[][]> {
		const payload = await postJson(
			`${baseUrl}/embeddings`,
			{
				model: config.model,
				input: texts.map((text) => `${prefix}${text}`),
				...(expected ? { dimensions: expected } : {}),
			},
			config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
			config.timeoutMs,
		)
		const data = (payload as { data?: { embedding?: unknown; index?: number }[] } | null)?.data
		if (!Array.isArray(data) || data.length !== texts.length) {
			throw new EmbeddingProviderError('bad_response', false)
		}
		const ordered = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
		return ordered.map((item) => validateVector(item.embedding, expected))
	}

	return {
		id: 'openai',
		model: config.model,
		dimensions: expected,
		maxInputTokens: config.maxInputTokens,
		maxBatchSize: config.maxBatchSize,
		embedDocuments: (texts) => embed(texts, config.documentPrefix),
		async embedQuery(text) {
			const [vector] = await embed([text], config.queryPrefix)
			if (!vector) throw new EmbeddingProviderError('bad_response', false)
			return vector
		},
	}
}

function workersAiProvider(config: EmbeddingConfig): EmbeddingProvider {
	const url = `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/run/${config.model}`
	const expected = config.dimensions || null

	async function embed(texts: string[]): Promise<number[][]> {
		const payload = await postJson(
			url,
			{ text: texts },
			{ authorization: `Bearer ${config.apiKey}` },
			config.timeoutMs,
		)
		const data = (payload as { result?: { data?: unknown } } | null)?.result?.data
		if (!Array.isArray(data) || data.length !== texts.length) {
			throw new EmbeddingProviderError('bad_response', false)
		}
		return data.map((item) => validateVector(item, expected))
	}

	return {
		id: 'workers-ai',
		model: config.model,
		dimensions: expected,
		maxInputTokens: config.maxInputTokens,
		maxBatchSize: config.maxBatchSize,
		embedDocuments: (texts) => embed(texts),
		async embedQuery(text) {
			const [vector] = await embed([text])
			if (!vector) throw new EmbeddingProviderError('bad_response', false)
			return vector
		},
	}
}

function integerInRange(value: unknown, min: number, max: number): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function validBaseUrl(value: string): boolean {
	if (!value.trim()) return true
	try {
		const url = new URL(value)
		return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
	} catch {
		return false
	}
}

function validEmbeddingConfig(config: EmbeddingConfig): boolean {
	if (!config.enabled || typeof config.model !== 'string' || !config.model.trim()) return false
	if (
		!integerInRange(config.timeoutMs, 1_000, 120_000) ||
		!integerInRange(config.maxBatchSize, 1, 256) ||
		!integerInRange(config.maxInputTokens, 1, 32_768) ||
		!integerInRange(config.dimensions, 0, 8_192)
	) {
		return false
	}
	switch (config.provider) {
		case 'openai':
			return Boolean(config.apiKey.trim() || config.baseUrl.trim()) && validBaseUrl(config.baseUrl)
		case 'workers-ai':
			return Boolean(config.accountId.trim() && config.apiKey.trim())
		default:
			return false
	}
}

export function embeddingConfigured(): boolean {
	return validEmbeddingConfig(useRuntimeConfig().embedding)
}

export function getEmbeddingProvider(): EmbeddingProvider | null {
	const config = useRuntimeConfig().embedding
	if (!validEmbeddingConfig(config)) return null
	switch (config.provider) {
		case 'openai':
			return openAiCompatibleProvider(config)
		case 'workers-ai':
			return workersAiProvider(config)
		default:
			return null
	}
}
