import http from 'node:http';
import { createApp } from '../server/app.js';
import { createMemoryStore } from '../server/store/memory.js';
import { addDays, localNow } from '../server/time.js';

export const SITE = {
	url: 'https://brightsmile.example/',
	host: 'brightsmile.example',
	pages: [{ url: 'https://brightsmile.example/', title: 'Bright Smile Dental', description: '', headings: ['Family dentist in Leeds'], text: 'Check-up £45. Open Mon-Fri 9-5.' }],
	ld: [],
	phones: ['+441130000000'],
	emails: ['hello@brightsmile.example'],
	signals: { https: true, homeMs: 900, homeBytes: 200_000, viewport: true, themeColor: '#0a7cff', ogImage: '', icon: '', siteName: '', generator: '', copyrightYear: 2019, forms: 0, bookingWidget: false, bookingLinks: [], bookingText: true, chatWidget: false, clickToCall: true, pagesRead: 1 },
};

export const PROFILE = {
	name: 'Bright Smile Dental',
	niche: 'clinic',
	tagline: 'Gentle family dentistry in Leeds',
	summary: 'A family dental practice in Leeds.',
	address: '1 Park Row, Leeds',
	city: 'Leeds',
	country: 'United Kingdom',
	timezone: 'Europe/London',
	currency: 'GBP',
	phone: '0113 000 0000',
	email: '',
	hours: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, open: '08:00', close: '20:00' })),
	hoursNote: '',
	services: [{ name: 'Check-up', price: '£45', minutes: 30, description: '' }],
	faqs: [{ q: 'Do you take new patients?', a: 'Yes, we welcome new NHS and private patients.' }],
	team: [{ name: 'Dr Sarah Khan', role: 'Principal dentist' }],
	bookingMethod: 'phone only',
};

/** A fake Gemini: returns PROFILE for profile requests; for chat it books the first free time tomorrow. */
export function fakeGemini(log = []) {
	return {
		enabled: true,
		async generate(body) {
			log.push(body);
			if (body.generationConfig?.responseSchema) return { candidates: [{ content: { parts: [{ text: JSON.stringify(PROFILE) }] } }] };
			const last = body.contents.at(-1);
			const fr = last.parts.find((p) => p.functionResponse)?.functionResponse;
			const userText = last.parts.find((p) => p.text)?.text || '';
			if (fr?.name === 'check_availability') {
				const t = fr.response.free_times[0]?.time;
				return { candidates: [{ content: { parts: [{ functionCall: { name: 'book', args: { name: 'Test Person', phone: '07700 900123', date: fr.response.date, time: t, service: 'Check-up' } } }] } }] };
			}
			if (fr?.name === 'book') return { candidates: [{ content: { parts: [{ text: `Booked, reference ${fr.response.reference}.` }] } }] };
			if (/book/i.test(userText)) {
				const date = addDays(localNow(new Date(), 'Europe/London').date, 1);
				return { candidates: [{ content: { parts: [{ functionCall: { name: 'check_availability', args: { date, service: 'Check-up' } } }] } }] };
			}
			return { candidates: [{ content: { parts: [{ text: 'Yes, we welcome new patients.' }] } }] };
		},
	};
}

export async function startServer({ read = async () => structuredClone(SITE), gemini = fakeGemini(), alerts = [] } = {}) {
	const store = await createMemoryStore();
	const config = {
		root: new URL('..', import.meta.url).pathname,
		publicUrl: 'https://previews.example',
		geminiApiKey: 'test',
		adminPassword: 'secret-pass',
		jwtSecret: 'test-secret',
		owner: { name: 'Muhammad Abdullah', email: '', linkedin: 'https://linkedin.example', fiverr: 'https://fiverr.example' },
		previewDays: 14,
		maxPages: 5,
		chatPerIpPerHour: 100,
		dailyChatLimit: 100,
	};
	const app = createApp({ config, store, gemini, read, alert: (t) => alerts.push(t) });
	const server = http.createServer(app.handler);
	await new Promise((r) => server.listen(0, r));
	const base = `http://127.0.0.1:${server.address().port}`;
	const call = async (method, path, { body, token } = {}) => {
		const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
		return { status: res.status, body: await res.json().catch(() => null) };
	};
	return { store, server, base, call, alerts, close: () => new Promise((r) => server.close(r)) };
}
