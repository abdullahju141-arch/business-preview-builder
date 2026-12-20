import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { attachRelay } from '../server/relay.js';
import { createMemoryStore } from '../server/store/memory.js';
import { addDays, localNow } from '../server/time.js';
import { PROFILE } from './harness.js';
import { startMockGemini } from './mock-gemini.js';

async function setup(liveUrl) {
	const store = await createMemoryStore();
	const config = { root: new URL('..', import.meta.url).pathname, publicUrl: '', geminiApiKey: 'test-key', liveModel: 'gemini-3.8-live', voice: 'Kore', liveUrl, adminPassword: 'p', jwtSecret: 'x'.repeat(32), owner: {}, maxCallSeconds: 60, callsPerIpPerHour: 6, dailyCallLimit: 100, chatPerIpPerHour: 10, dailyChatLimit: 10, previewDays: 14 };
	const app = createApp({ config, store, gemini: { enabled: true } });
	const server = http.createServer(app.handler);
	attachRelay(server, { config, store, findLivePreview: app.findLivePreview });
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const preview = await store.previews.create({ slug: 'bright-smile-abc123', status: 'live', profile: { ...PROFILE, assistantName: 'Ava' }, expiresAt: new Date(Date.now() + 86_400_000) });
	return { store, server, preview, base: `127.0.0.1:${server.address().port}` };
}

function runCall(base, slug) {
	return new Promise((resolve) => {
		const ws = new WebSocket(`ws://${base}/api/call?p=${slug}`);
		const events = [];
		let audio = 0;
		ws.on('message', (data, isBinary) => {
			if (isBinary) return void (audio += data.length);
			const msg = JSON.parse(data.toString());
			events.push(msg);
			if (msg.type === 'status' && msg.state === 'ready') for (let i = 0; i < 8; i += 1) ws.send(Buffer.alloc(1280));
		});
		ws.on('close', () => resolve({ events, audio }));
	});
}

test('a voice call books into the preview calendar with the business prompt', async () => {
	const date = addDays(localNow(new Date(), 'Europe/London').date, 2);
	const mock = await startMockGemini({ date });
	const h = await setup(mock.url);
	try {
		const { events, audio } = await runCall(h.base, h.preview.slug);
		assert.ok(audio > 0, 'assistant voice reached the browser');
		const setup = mock.log.setups[0];
		assert.match(setup.systemInstruction.parts[0].text, /Bright Smile Dental/);
		assert.ok(setup.tools[0].functionDeclarations.some((d) => d.name === 'end_call'));
		const booked = await h.store.bookings.find({ previewId: h.preview.id, status: 'booked' });
		assert.equal(booked.length, 1);
		assert.ok(events.some((e) => e.type === 'tool' && e.name === 'book' && e.phase === 'done' && e.result.booked));
		assert.ok(events.some((e) => e.type === 'end'));
		const calls = await h.store.events.find({ previewId: h.preview.id, type: 'call' });
		assert.equal(calls.length, 1);
	} finally {
		await mock.close();
		await new Promise((r) => h.server.close(r));
	}
});

test('unknown or expired previews cannot start a call', async () => {
	const h = await setup('ws://127.0.0.1:1/unused');
	try {
		const { events } = await runCall(h.base, 'does-not-exist-1');
		assert.equal(events.find((e) => e.type === 'error')?.code, 'not_found');
	} finally {
		await new Promise((r) => h.server.close(r));
	}
});
