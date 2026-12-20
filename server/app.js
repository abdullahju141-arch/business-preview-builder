/**
 * HTTP routes (no framework): public preview pages and API, admin API and static files.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError, rateLimiter, readJson, samePassword, signToken, verifyToken } from './http.js';
import { websiteFindings } from './lib/check.js';
import { chatReply } from './lib/chat.js';
import { AiError } from './lib/gemini.js';
import { hoursText } from './lib/assistant.js';
import { FetchError } from './lib/net.js';
import { NICHES, NICHE_IDS, niche } from './lib/niches.js';
import { buildProfile, makeSlug, sanitizeProfile } from './lib/profile.js';
import { readWebsite, readPasted } from './lib/reader.js';

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.json': 'application/json; charset=utf-8',
};
const SECURITY_HEADERS = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Frame-Options': 'DENY',
	'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
	// Previews are private links for one business: keep them out of search engines.
	'X-Robots-Tag': 'noindex, nofollow',
};

function send(res, status, body, headers = {}) {
	res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
	res.end(body);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
const DAY = 86_400_000;

export function createApp({ config, store, gemini, read = readWebsite, now = () => new Date(), alert = () => {} }) {
	const publicDir = path.join(config.root, 'public');
	const loginLimit = rateLimiter(10, 15 * 60 * 1000);
	const chatLimit = rateLimiter(config.chatPerIpPerHour, 60 * 60 * 1000);
	const openLimit = rateLimiter(30, 60 * 60 * 1000);
	let chatDay = '';
	let chatsToday = 0;

	const isAdmin = (req) => {
		const payload = verifyToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), config.jwtSecret);
		return Boolean(payload && payload.role === 'admin');
	};
	const requireAdmin = (req) => {
		if (!isAdmin(req)) throw new HttpError(401, 'Please log in.');
	};

	async function findLivePreview(slug) {
		if (typeof slug !== 'string' || !/^[a-z0-9-]{6,60}$/.test(slug)) return null;
		const preview = await store.previews.findOne({ slug });
		if (!preview || preview.status !== 'live') return null;
		if (preview.expiresAt && new Date(preview.expiresAt) < now()) return null;
		return preview;
	}

	async function getPreview(id) {
		const preview = await store.previews.findById(String(id));
		if (!preview) throw new HttpError(404, 'Preview not found.');
		return preview;
	}

	function publicView(preview) {
		const p = preview.profile;
		const t = niche(p.niche);
		const findings = preview.findings || [];
		return {
			slug: preview.slug,
			status: preview.status,
			website: preview.url,
			name: p.name,
			niche: p.niche,
			nicheLabel: t.label,
			people: t.people,
			tagline: p.tagline,
			summary: p.summary,
			assistantName: p.assistantName,
			role: t.role,
			color: p.color,
			logo: p.logo,
			address: p.address,
			phone: p.phone,
			hours: hoursText(p),
			services: p.services.slice(0, 8),
			faqs: p.faqs.slice(0, 6),
			canBook: Boolean(t.booking),
			bookingNoun: t.booking?.noun || '',
			leadNoun: t.leadNoun,
			starters: t.starters,
			findings: [...findings.filter((f) => !f.good && !f.hidden).slice(0, 4), ...findings.filter((f) => f.good && !f.hidden).slice(0, 2)],
			voice: Boolean(config.geminiApiKey),
			owner: config.owner,
			expiresAt: preview.expiresAt,
		};
	}

	async function stats(preview) {
		const [chats, calls, bookings, messages] = await Promise.all([
			store.events.count({ previewId: preview.id, type: 'chat' }),
			store.events.count({ previewId: preview.id, type: 'call' }),
			store.bookings.count({ previewId: preview.id, status: 'booked' }),
			store.messages.count({ previewId: preview.id }),
		]);
		return { opens: preview.opens || 0, chats, calls, bookings, messages };
	}

	function adminSummary(preview) {
		return {
			id: preview.id,
			slug: preview.slug,
			url: preview.url,
			status: preview.status,
			name: preview.profile?.name,
			niche: preview.profile?.niche,
			createdAt: preview.createdAt,
			publishedAt: preview.publishedAt,
			expiresAt: preview.expiresAt,
			firstOpenedAt: preview.firstOpenedAt,
			lastOpenedAt: preview.lastOpenedAt,
			link: `${config.publicUrl}/p/${preview.slug}`,
		};
	}

	async function api(req, res, url) {
		const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
		const method = req.method;

		// ---------- public ----------
		if (parts[1] === 'health') return json(res, 200, { ok: true, store: store.kind, ai: Boolean(config.geminiApiKey) });
		if (parts[1] === 'niches' && method === 'GET') return json(res, 200, { niches: NICHE_IDS.map((id) => ({ id, label: NICHES[id].label })) });

		if (parts[1] === 'p' && parts[2]) {
			let preview = await findLivePreview(parts[2]);
			if (!preview && isAdmin(req)) {
				const draft = await store.previews.findOne({ slug: parts[2] });
				if (draft) preview = draft;
			}
			if (!preview) throw new HttpError(404, 'This preview has expired or does not exist.');

			if (!parts[3] && method === 'GET') return json(res, 200, { preview: publicView(preview) });

			if (parts[3] === 'open' && method === 'POST') {
				if (isAdmin(req) || !openLimit(clientIp(req))) return json(res, 200, { ok: true });
				const at = now();
				const first = !preview.opens;
				const quietFor = preview.lastOpenedAt ? at - new Date(preview.lastOpenedAt) : Infinity;
				await store.previews.update(preview.id, { opens: (preview.opens || 0) + 1, firstOpenedAt: preview.firstOpenedAt || at, lastOpenedAt: at });
				await store.events.create({ previewId: preview.id, type: 'open', expiresAt: new Date(at.getTime() + 30 * DAY) });
				if (first || quietFor > 6 * 60 * 60 * 1000) alert(`👀 ${preview.profile.name} ${first ? 'opened their preview for the first time' : 'came back to their preview'}: ${config.publicUrl}/p/${preview.slug}`);
				return json(res, 200, { ok: true });
			}

			if (parts[3] === 'chat' && method === 'POST') {
				const body = await readJson(req, 40_000);
				const message = String(body.message || '').trim();
				if (!message) throw new HttpError(400, 'Type a message first.');
				if (!gemini.enabled) throw new HttpError(503, 'The assistant is offline right now.');
				const today = now().toISOString().slice(0, 10);
				if (today !== chatDay) {
					chatDay = today;
					chatsToday = 0;
				}
				if (chatsToday >= config.dailyChatLimit) throw new HttpError(429, 'The demo has reached its message limit for today. Please try again tomorrow.');
				if (!chatLimit(clientIp(req))) throw new HttpError(429, 'You have sent a lot of messages. Please wait a few minutes.');
				chatsToday += 1;
				const result = await chatReply({ preview, history: body.history, message, gemini, store, now: now(), alert });
				if (!isAdmin(req)) await store.events.create({ previewId: preview.id, type: 'chat', expiresAt: new Date(now().getTime() + 30 * DAY) });
				return json(res, 200, result);
			}
			throw new HttpError(404, 'Not found.');
		}

		// ---------- admin ----------
		if (parts[1] === 'admin') {
			if (parts[2] === 'login' && method === 'POST') {
				if (!loginLimit(clientIp(req))) throw new HttpError(429, 'Too many attempts. Wait 15 minutes.');
				const { password } = await readJson(req);
				if (!password || !samePassword(password, config.adminPassword)) throw new HttpError(401, 'Wrong password.');
				return json(res, 200, { token: signToken({ role: 'admin' }, config.jwtSecret, 7 * 24 * 60 * 60) });
			}
			requireAdmin(req);

			if (parts[2] === 'previews' && !parts[3]) {
				if (method === 'GET') {
					const rows = await store.previews.find({}, { sort: { createdAt: -1 }, limit: 200 });
					return json(res, 200, { previews: await Promise.all(rows.map(async (p) => ({ ...adminSummary(p), stats: await stats(p) }))), ai: Boolean(config.geminiApiKey) });
				}
				if (method === 'POST') {
					const body = await readJson(req);
					const nicheHint = NICHE_IDS.includes(body.niche) ? body.niche : 'auto';
					if (!gemini.enabled) throw new HttpError(503, 'Set GEMINI_API_KEY first.');
					let site;
					try {
						site = body.text ? readPasted(String(body.url || ''), body.text) : await read(String(body.url || ''), { maxPages: config.maxPages });
					} catch (error) {
						if (error instanceof FetchError) throw new HttpError(422, error.message, { canPaste: error.code !== 'short' });
						throw error;
					}
					const profile = await buildProfile(site, { gemini, nicheHint });
					const at = now();
					const preview = await store.previews.create({
						slug: makeSlug(profile.name),
						status: 'draft',
						url: site.url,
						niche: profile.niche,
						profile,
						signals: site.signals,
						pagesRead: site.pages.map((p) => ({ url: p.url, title: p.title })),
						findings: site.signals.manual ? [] : websiteFindings(site, profile, at),
						manual: Boolean(site.signals.manual),
						opens: 0,
						expiresAt: new Date(at.getTime() + config.previewDays * DAY),
					});
					return json(res, 201, { preview: { ...adminSummary(preview), profile: preview.profile, findings: preview.findings, pagesRead: preview.pagesRead } });
				}
			}

			if (parts[2] === 'previews' && parts[3]) {
				const preview = await getPreview(parts[3]);
				if (!parts[4] && method === 'GET') {
					const [bookings, messages] = await Promise.all([
						store.bookings.find({ previewId: preview.id }, { sort: { createdAt: -1 }, limit: 50 }),
						store.messages.find({ previewId: preview.id }, { sort: { createdAt: -1 }, limit: 50 }),
					]);
					return json(res, 200, {
						preview: { ...adminSummary(preview), profile: preview.profile, findings: preview.findings, pagesRead: preview.pagesRead, stats: await stats(preview) },
						bookings: bookings.map(({ slotKeys, ...b }) => b),
						messages,
					});
				}
				if (!parts[4] && method === 'PUT') {
					const body = await readJson(req, 100_000);
					const edited = body.profile || {};
					const profile = {
						...sanitizeProfile(edited, { host: preview.profile.name, phones: [], emails: [], signals: {} }, NICHE_IDS.includes(edited.niche) ? edited.niche : preview.profile.niche),
						assistantName: String(edited.assistantName || 'Ava').trim().slice(0, 30) || 'Ava',
						color: /^#[0-9a-f]{6}$/i.test(edited.color) ? edited.color : preview.profile.color,
						logo: /^https?:\/\//.test(edited.logo || '') ? String(edited.logo).slice(0, 500) : '',
						image: preview.profile.image,
					};
					const hidden = new Set(Array.isArray(body.hiddenFindings) ? body.hiddenFindings : []);
					const findings = (preview.manual ? [] : websiteFindings({ signals: preview.signals || {} }, profile, now())).map((f) => ({ ...f, hidden: hidden.has(f.id) }));
					const updated = await store.previews.update(preview.id, { profile, niche: profile.niche, findings });
					return json(res, 200, { preview: { ...adminSummary(updated), profile: updated.profile, findings: updated.findings, pagesRead: updated.pagesRead } });
				}
				if (parts[4] === 'publish' && method === 'POST') {
					const at = now();
					const updated = await store.previews.update(preview.id, { status: 'live', publishedAt: preview.publishedAt || at, expiresAt: new Date(at.getTime() + config.previewDays * DAY) });
					return json(res, 200, { preview: adminSummary(updated) });
				}
				if (parts[4] === 'unpublish' && method === 'POST') {
					const updated = await store.previews.update(preview.id, { status: 'draft' });
					return json(res, 200, { preview: adminSummary(updated) });
				}
				if (!parts[4] && method === 'DELETE') {
					await Promise.all([
						store.bookings.removeMany({ previewId: preview.id }),
						store.messages.removeMany({ previewId: preview.id }),
						store.events.removeMany({ previewId: preview.id }),
					]);
					await store.previews.remove(preview.id);
					return json(res, 200, { ok: true });
				}
			}
		}
		throw new HttpError(404, 'Not found.');
	}

	async function serveFile(res, file, status = 200) {
		try {
			const body = await fs.readFile(file);
			const ext = path.extname(file);
			send(res, status, body, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
		} catch {
			send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
		}
	}

	async function handler(req, res) {
		const url = new URL(req.url, 'http://localhost');
		try {
			if (url.pathname.startsWith('/api/')) return await api(req, res, url);
			if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
			if (url.pathname === '/admin' || url.pathname === '/admin/') return serveFile(res, path.join(publicDir, 'admin.html'));
			if (/^\/p\/[a-z0-9-]+\/?$/.test(url.pathname)) return serveFile(res, path.join(publicDir, 'preview.html'));
			if (url.pathname === '/') return serveFile(res, path.join(publicDir, 'index.html'));
			const file = path.normalize(path.join(publicDir, url.pathname));
			if (!file.startsWith(publicDir + path.sep)) throw new HttpError(404, 'Not found.');
			return serveFile(res, file);
		} catch (error) {
			const status = error instanceof HttpError ? error.status : error instanceof AiError ? (error.code === 'quota' ? 429 : 502) : 500;
			if (status === 500) console.error('[http]', error);
			if (url.pathname.startsWith('/api/')) return json(res, status, { error: status === 500 ? 'Something went wrong. Please try again.' : error.message, ...(error.extra || {}) });
			return send(res, status, 'Error', { 'Content-Type': 'text/plain' });
		}
	}

	return { handler, findLivePreview };
}
