/**
 * Minimal Gemini REST client (generateContent). Swappable in tests.
 */

export class AiError extends Error {
	constructor(message, code = 'ai') {
		super(message);
		this.code = code;
	}
}

export function createGemini(config, fetchImpl = globalThis.fetch) {
	return {
		enabled: Boolean(config.geminiApiKey),
		model: config.textModel,
		async generate(body, { timeoutMs = 60_000, model = config.textModel } = {}) {
			if (!config.geminiApiKey) throw new AiError('The AI is not set up (no GEMINI_API_KEY).', 'offline');
			const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
			let res;
			try {
				res = await fetchImpl(url, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiApiKey },
					body: JSON.stringify(body),
					signal: AbortSignal.timeout(timeoutMs),
				});
			} catch (error) {
				throw new AiError(error.name === 'TimeoutError' ? 'The AI took too long to answer.' : `Could not reach the AI (${error.message}).`, 'network');
			}
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				const message = data?.error?.message || `HTTP ${res.status}`;
				throw new AiError(res.status === 429 ? 'The AI is busy (quota reached). Try again in a minute.' : `The AI returned an error: ${message}`, res.status === 429 ? 'quota' : 'ai');
			}
			return data;
		},
	};
}

export function partsOf(response) {
	return response?.candidates?.[0]?.content?.parts || [];
}

export function textOf(response) {
	return partsOf(response)
		.filter((p) => typeof p.text === 'string' && !p.thought)
		.map((p) => p.text)
		.join('')
		.trim();
}

export function parseJson(text) {
	const cleaned = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
	try {
		return JSON.parse(cleaned);
	} catch {
		const m = cleaned.match(/\{[\s\S]*\}/);
		if (m) return JSON.parse(m[0]);
		throw new AiError('The AI returned something that was not valid JSON.', 'json');
	}
}
