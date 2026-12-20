import assert from 'node:assert/strict';
import { test } from 'node:test';
import { websiteFindings } from '../server/lib/check.js';
import { checkUrl, isPrivateIp } from '../server/lib/net.js';
import { readWebsite } from '../server/lib/reader.js';
import { runTool, systemPrompt, toolDeclarations } from '../server/lib/assistant.js';
import { createMemoryStore } from '../server/store/memory.js';
import { addDays, localNow } from '../server/time.js';
import { PROFILE, SITE } from './harness.js';

test('blocks private and internal addresses', () => {
	for (const ip of ['127.0.0.1', '10.0.0.8', '192.168.0.2', '169.254.169.254', '::1', 'fd12::1', '::ffff:10.0.0.1']) assert.ok(isPrivateIp(ip), ip);
	assert.ok(!isPrivateIp('93.184.216.34'));
	for (const bad of ['http://localhost/', 'http://10.0.0.1/', 'https://x.com:8443/', 'http://user:pw@x.com/', 'http://intranet/']) assert.throws(() => checkUrl(bad), bad);
	assert.equal(checkUrl('brightsmile.co.uk').href, 'https://brightsmile.co.uk/');
});

test('reader follows useful links, respects robots.txt and skips junk', async () => {
	const pages = {
		'https://shop.example/robots.txt': 'User-agent: *\nDisallow: /secret',
		'https://shop.example/': '<title>Corner Bakery</title><meta name=viewport content=x><a href="/menu">Our menu</a><a href="/secret/prices">Prices</a><a href="/about">About us</a><a href="/blog/2023/05/news">News</a><a href="https://other.example/services">Elsewhere</a><a href="/files/menu.pdf">PDF menu</a><a href="tel:+15551234567">Call</a><p>Fresh bread every morning in Calgary since 1998, sourdough, rye and pastries baked daily.</p>',
		'https://shop.example/menu': '<title>Menu</title><ul><li>Sourdough loaf $7</li><li>Croissant $3.50</li></ul>',
		'https://shop.example/about': '<title>About</title><p>Family run.</p>',
	};
	const visited = [];
	const fetchPage = async (url) => {
		visited.push(url);
		if (!(url in pages)) return { url, status: 404, contentType: 'text/html', html: '', ms: 10, bytes: 0 };
		return { url, status: 200, contentType: url.endsWith('.txt') ? 'text/plain' : 'text/html', html: pages[url], ms: 120, bytes: pages[url].length };
	};
	const site = await readWebsite('shop.example', { fetchPage, maxPages: 5 });
	assert.deepEqual(site.pages.map((p) => p.url).sort(), ['https://shop.example/', 'https://shop.example/about', 'https://shop.example/menu']);
	assert.ok(!visited.some((u) => u.includes('/secret') || u.includes('other.example') || u.endsWith('.pdf')));
	assert.match(site.pages.find((p) => p.url.endsWith('/menu')).text, /Croissant \$3\.50/);
	assert.deepEqual(site.phones, ['+15551234567']);
	assert.equal(site.signals.clickToCall, true);
});

test('website check only reports what was seen', () => {
	const f = websiteFindings(SITE, { ...PROFILE, services: [{ name: 'Check-up', price: '' }] }, new Date('2026-12-20'));
	const ids = Object.fromEntries(f.map((x) => [x.id, x.good]));
	assert.equal(ids.mobile, true);
	assert.equal(ids.booking, false);
	assert.equal(ids.chat, false);
	assert.equal(ids.call, true);
	assert.equal(ids.fresh, false);
	assert.equal(ids.prices, false);
	assert.equal(ids.https, undefined, 'secure sites get no https warning');
});

test('assistant prompt sticks to the business facts and niche tools', () => {
	const preview = { id: 'p1', profile: { ...PROFILE, assistantName: 'Ava' } };
	const prompt = systemPrompt(preview, { now: new Date('2026-12-21T10:00:00Z') });
	assert.match(prompt, /AI receptionist for Bright Smile Dental in Leeds/);
	assert.match(prompt, /Check-up: £45/);
	assert.match(prompt, /emergency/);
	assert.deepEqual(toolDeclarations(preview.profile).map((t) => t.name), ['check_availability', 'book', 'cancel_booking', 'take_message']);
	assert.deepEqual(toolDeclarations({ ...PROFILE, niche: 'homeservices' }).map((t) => t.name), ['take_message']);
	assert.ok(toolDeclarations(PROFILE, { voice: true, blocking: true }).every((t) => t.behavior === 'BLOCKING'));
	const noHours = systemPrompt({ id: 'p', profile: { ...PROFILE, hours: [] } });
	assert.match(noHours, /not listed on the website/);
});

test('restaurant tables: several bookings can share a time, up to capacity', async () => {
	const store = await createMemoryStore();
	const preview = { id: 'r1', profile: { ...PROFILE, name: 'Luigi Trattoria', niche: 'restaurant', services: [] } };
	const now = new Date();
	const date = addDays(localNow(now, 'Europe/London').date, 2);
	const ctx = { preview, store, now };
	const avail = await runTool('check_availability', { date, party_size: 4 }, ctx);
	const time = avail.free_times[0].time;
	const refs = [];
	for (let i = 0; i < 5; i += 1) {
		const r = await runTool('book', { name: `Guest ${i}`, phone: `0770090012${i}`, date, time, party_size: 2 }, ctx);
		refs.push(r);
	}
	const ok = refs.filter((r) => r.booked).length;
	assert.ok(ok >= 3 && ok <= 4, `booked ${ok} tables at one time`);
	assert.match(refs.at(-1).error || '', /no longer free/);
	assert.match(refs[0].note, /demo calendar/);
	const big = await runTool('check_availability', { date, party_size: 20 }, ctx);
	assert.match(big.error, /groups over 12/);
	const cancel = await runTool('cancel_booking', { phone: '07700900120' }, ctx);
	assert.equal(cancel.cancelled, true);
	const past = await runTool('check_availability', { date: '2020-01-01' }, ctx);
	assert.match(past.error, /past/);
});

test('readPasted builds a read from pasted text; fetchPage sends browser headers', async () => {
	const { readPasted } = await import('../server/lib/reader.js');
	const { BROWSER_UA } = await import('../server/lib/net.js');
	const r = readPasted('example.com', 'Hello there. Call +44 113 000 0000 or write to a@b.co.uk. '.repeat(5));
	assert.equal(r.host, 'example.com');
	assert.equal(r.signals.manual, true);
	assert.ok(r.phones.length === 1 && r.emails[0] === 'a@b.co.uk');
	assert.throws(() => readPasted('', 'short'), /at least a few sentences/);
	assert.match(BROWSER_UA, /Chrome\//);
});

test('no "No prices shown" claim when the site has a fees page or shows amounts', () => {
	const profile = { niche: 'clinic', services: [{ name: 'Check-up', price: '' }], hours: [{ day: 1, open: '09:00', close: '17:00' }] };
	const without = websiteFindings({ signals: { viewport: true } }, profile);
	assert.ok(without.some((f) => f.id === 'prices'));
	const withFees = websiteFindings({ signals: { viewport: true, priceInfo: true } }, profile);
	assert.ok(!withFees.some((f) => f.id === 'prices'));
});

test('profile: country codes become names, currency falls back to the country, all languages kept', async () => {
	const { sanitizeProfile } = await import('../server/lib/profile.js');
	const read = { url: 'https://x.example/', host: 'x.example', pages: [], ld: [], phones: [], emails: [], signals: {} };
	const p = sanitizeProfile({ name: 'Scotia Dental', niche: 'clinic', country: 'CA', currency: '', timezone: '', languages: ['English', 'Arabic', 'Mandarin', 'French', 'Hindi', 'Telugu', 'Farsi'] }, read, 'auto');
	assert.equal(p.country, 'Canada');
	assert.equal(p.currency, 'CAD');
	assert.equal(p.timezone, 'America/Toronto');
	assert.equal(p.languages.length, 7);
});

test('no "No enquiry form" claim when the site has a contact page or the AI saw a form; US phones formatted', async () => {
	const profile = { niche: 'clinic', services: [], hours: [{ day: 1, open: '09:00', close: '17:00' }], bookingMethod: 'phone only' };
	assert.ok(websiteFindings({ signals: { forms: 0 } }, profile).some((f) => f.id === 'form'));
	assert.ok(!websiteFindings({ signals: { forms: 0, contactPage: true } }, profile).some((f) => f.id === 'form'));
	assert.ok(!websiteFindings({ signals: { forms: 0 } }, { ...profile, bookingMethod: 'phone or online form' }).some((f) => f.id === 'form'));
	const { sanitizeProfile } = await import('../server/lib/profile.js');
	const read = { url: 'https://x.example/', host: 'x.example', pages: [], ld: [], phones: [], emails: [], signals: {} };
	assert.equal(sanitizeProfile({ name: 'McLane', niche: 'clinic', country: 'US', phone: '5122928002' }, read, 'auto').phone, '(512) 292-8002');
	assert.equal(sanitizeProfile({ name: 'Burley', niche: 'clinic', country: 'United Kingdom', phone: '0113 2746160' }, read, 'auto').phone, '0113 2746160');
});
