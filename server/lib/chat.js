/**
 * Text chat with a preview's assistant: Gemini with function calling, tools run on the server.
 */

import { AiError, partsOf, textOf } from './gemini.js';
import { runTool, systemPrompt, toolDeclarations } from './assistant.js';

const SAFE = ['booked', 'reference', 'day', 'time', 'cancelled', 'saved', 'open', 'error'];

export function cleanHistory(history) {
	if (!Array.isArray(history)) return [];
	return history
		.slice(-12)
		.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
		.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text.slice(0, 1200) }] }));
}

export async function chatReply({ preview, history, message, gemini, store, now = new Date(), alert }) {
	const contents = [...cleanHistory(history), { role: 'user', parts: [{ text: String(message).slice(0, 1200) }] }];
	// The conversation must start with the user.
	while (contents.length && contents[0].role !== 'user') contents.shift();
	const actions = [];
	const base = {
		systemInstruction: { parts: [{ text: systemPrompt(preview, { now }) }] },
		tools: [{ functionDeclarations: toolDeclarations(preview.profile) }],
		generationConfig: { temperature: 0.4, maxOutputTokens: 900 },
	};
	for (let round = 0; round < 5; round += 1) {
		const response = await gemini.generate({ ...base, contents }, { timeoutMs: 30_000 });
		const parts = partsOf(response);
		const calls = parts.filter((p) => p.functionCall);
		if (!calls.length) {
			const reply = textOf(response);
			if (!reply) throw new AiError('The assistant did not answer. Please try again.', 'empty');
			return { reply, actions };
		}
		contents.push({ role: 'model', parts });
		const responses = [];
		for (const part of calls) {
			const { name, args } = part.functionCall;
			const result = await runTool(name, args || {}, { preview, store, now, alert, source: 'chat' });
			const summary = Object.fromEntries(SAFE.filter((k) => result[k] !== undefined).map((k) => [k, result[k]]));
			if (Array.isArray(result.free_times)) summary.free = result.free_times.map((f) => f.spoken);
			actions.push({ tool: name, result: summary });
			responses.push({ functionResponse: { name, ...(part.functionCall.id ? { id: part.functionCall.id } : {}), response: result } });
		}
		contents.push({ role: 'user', parts: responses });
	}
	return { reply: 'Sorry, that took too many steps. Could you ask again in a simpler way?', actions };
}
