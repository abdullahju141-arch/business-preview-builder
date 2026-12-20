import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from './harness.js';

async function adminToken(h) {
	const r = await h.call('POST', '/api/admin/login', { body: { password: 'secret-pass' } });
	assert.equal(r.status, 200);
	return r.body.token;
}

test('admin creates, edits and publishes a preview; drafts stay private', async () => {
	const h = await startServer();
	try {
		assert.equal((await h.call('POST', '/api/admin/login', { body: { password: 'nope' } })).status, 401);
		assert.equal((await h.call('GET', '/api/admin/previews')).status, 401);
		const token = await adminToken(h);
		const created = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example', niche: 'auto' } });
		assert.equal(created.status, 201);
		const p = created.body.preview;
		assert.equal(p.status, 'draft');
		assert.match(p.slug, /^bright-smile-dental-[0-9a-f]{8}$/);
		assert.equal(p.profile.niche, 'clinic');
		assert.equal(p.profile.color, '#0a7cff');
		assert.ok(p.findings.some((f) => f.id === 'booking' && !f.good));
		assert.ok(p.findings.some((f) => f.id === 'fresh' && /2019/.test(f.detail)));

		assert.equal((await h.call('GET', `/api/p/${p.slug}`)).status, 404, 'draft hidden from the public');
		assert.equal((await h.call('GET', `/api/p/${p.slug}`, { token })).status, 200, 'admin can view the draft');

		const edited = await h.call('PUT', `/api/admin/previews/${p.id}`, { token, body: { profile: { ...p.profile, assistantName: 'Maya', tagline: 'Edited' }, hiddenFindings: ['fresh'] } });
		assert.equal(edited.status, 200);
		assert.equal(edited.body.preview.profile.assistantName, 'Maya');
		assert.ok(edited.body.preview.findings.find((f) => f.id === 'fresh').hidden);

		assert.equal((await h.call('POST', `/api/admin/previews/${p.id}/publish`, { token })).status, 200);
		const pub = await h.call('GET', `/api/p/${p.slug}`);
		assert.equal(pub.status, 200);
		assert.equal(pub.body.preview.assistantName, 'Maya');
		assert.ok(!pub.body.preview.findings.some((f) => f.id === 'fresh'), 'hidden finding not shown');
		assert.ok(pub.body.preview.hours.includes('Monday'));
	} finally {
		await h.close();
	}
});

test('opens are tracked (not the admin), alert on first open', async () => {
	const h = await startServer();
	try {
		const token = await adminToken(h);
		const { body } = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example' } });
		const p = body.preview;
		await h.call('POST', `/api/admin/previews/${p.id}/publish`, { token });
		await h.call('POST', `/api/p/${p.slug}/open`, { token });
		assert.equal(h.alerts.length, 0, 'admin views do not alert');
		await h.call('POST', `/api/p/${p.slug}/open`);
		await h.call('POST', `/api/p/${p.slug}/open`);
		assert.equal(h.alerts.length, 1);
		assert.match(h.alerts[0], /Bright Smile Dental opened/);
		const list = await h.call('GET', '/api/admin/previews', { token });
		assert.equal(list.body.previews[0].stats.opens, 2);
	} finally {
		await h.close();
	}
});

test('chat answers and books through the demo calendar; bookings never overlap', async () => {
	const h = await startServer();
	try {
		const token = await adminToken(h);
		const { body } = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example' } });
		const p = body.preview;
		await h.call('POST', `/api/admin/previews/${p.id}/publish`, { token });
		const q = await h.call('POST', `/api/p/${p.slug}/chat`, { body: { message: 'Do you take new patients?' } });
		assert.equal(q.status, 200);
		assert.match(q.body.reply, /new patients/);

		const b1 = await h.call('POST', `/api/p/${p.slug}/chat`, { body: { message: 'Can I book a check-up tomorrow?', history: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hello!' }] } });
		assert.equal(b1.status, 200);
		assert.match(b1.body.reply, /Booked, reference BR-\d{4}/);
		assert.deepEqual(b1.body.actions.map((a) => a.tool), ['check_availability', 'book']);
		const b2 = await h.call('POST', `/api/p/${p.slug}/chat`, { body: { message: 'Book me too' } });
		assert.equal(b2.status, 200);
		const rows = await h.store.bookings.find({ previewId: p.id, status: 'booked' });
		assert.equal(rows.length, 2);
		assert.notEqual(rows[0].time, rows[1].time, 'second booking got a different slot');
		assert.ok(h.alerts.some((a) => /demo booking/.test(a)));
	} finally {
		await h.close();
	}
});

test('bad input is rejected cleanly', async () => {
	const { FetchError } = await import('../server/lib/net.js');
	const h = await startServer({ read: async () => { throw new FetchError('That website could not be found. Check the address.', 'network'); } });
	try {
		const token = await adminToken(h);
		const r = await h.call('POST', '/api/admin/previews', { token, body: { url: 'nope.invalid' } });
		assert.equal(r.status, 422);
		assert.match(r.body.error, /could not be found/);
		assert.equal((await h.call('GET', '/api/p/not-a-real-slug-123')).status, 404);
		assert.equal((await h.call('GET', '/api/p/../../etc')).status, 404);
	} finally {
		await h.close();
	}
});

test('blocked website: offers the paste fallback, and a pasted preview skips the website check', async () => {
	const { FetchError } = await import('../server/lib/net.js');
	const h = await startServer({ read: async () => { throw new FetchError('The website answered with an error (403).', 'status'); } });
	try {
		const token = await adminToken(h);
		const blocked = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example' } });
		assert.equal(blocked.status, 422);
		assert.equal(blocked.body.canPaste, true);

		const short = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example', text: 'too short' } });
		assert.equal(short.status, 422);
		assert.ok(!short.body.canPaste);

		const text = 'Bright Smile Dental, 1 Park Row, Leeds. Call 0113 000 0000 or email hello@brightsmile.example. ' + 'Family dentistry with check-ups, hygiene and whitening. '.repeat(4);
		const made = await h.call('POST', '/api/admin/previews', { token, body: { url: 'brightsmile.example', text } });
		assert.equal(made.status, 201);
		const p = made.body.preview;
		assert.deepEqual(p.findings, []);
		assert.equal(p.profile.name, 'Bright Smile Dental');

		const edited = await h.call('PUT', `/api/admin/previews/${p.id}`, { token, body: { profile: p.profile, hiddenFindings: [] } });
		assert.deepEqual(edited.body.preview.findings, [], 'editing does not invent website findings');
	} finally {
		await h.close();
	}
});
