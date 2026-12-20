/**
 * Reads a business website: the homepage plus the most useful pages (services, prices,
 * hours, team, contact, booking), up to `maxPages`. Respects robots.txt. Returns cleaned
 * page text for the AI and "signals" for the website check.
 */

import * as cheerio from 'cheerio';
import { FetchError, checkUrl, fetchPage as defaultFetch } from './net.js';

const USEFUL = [
	[/service|treatment|what-we-do|procedure|menu|food|drinks|pric|fee|cost|rates|package|plans/, 6],
	[/about|team|staff|doctor|dentist|meet|people|our-story|who-we-are/, 4],
	[/contact|hour|location|find-us|directions|visit/, 5],
	[/book|appointment|reserv|schedule|new-patient|patients|consult/, 5],
	[/insurance|finance|payment|faq|questions/, 4],
	[/propert|listing|for-sale|rent|homes/, 4],
	[/product|shop|store|collection|catalog/, 3],
	[/quote|estimate|areas|coverage/, 4],
	[/review|testimonial/, 1],
];
const SKIP = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|docx?|xlsx?|ics)$|\/(wp-admin|wp-login|cart|checkout|account|login|privacy|cookie|terms|feed|tag|author)\b|[?&](replytocom|share)=/i;
const BOOKING = /calendly|acuityscheduling|setmore|squareup\.com\/appointments|square\.site|book\.squareup|fresha|booksy|vagaro|mindbody|zocdoc|nexhealth|dentally|localmed|opentable|resy\.com|sevenrooms|toasttab|tock|yelp\.com\/reservations|simplybook|appointy|schedulicity|janeapp|cliniko|jane\.app|getjobber|housecallpro|servicetitan|bookeo|timely|phorest|treatwell|zenoti|glossgenius|youcanbook|hubspot\.com\/meetings|doctolib|healthengine|hotdoc|pabau|ubereats|doordash|grubhub|deliveroo|just-eat|skipthedishes/i;
const BOOK_TEXT = /\b(book( an?)?( appointment| online| now| a table| a visit| consultation)?|request (an )?appointment|schedule( an)? (appointment|visit|consultation)|reserve( a table)?|order online|get a (free )?quote|request a quote)\b/i;
const CHAT = /intercom|tawk\.to|driftt?\.com|crisp\.chat|livechatinc|hs-scripts|hubspot.*conversations|zdassets|zopim|tidio|olark|podium|birdeye.*webchat|freshchat|smartsupp|userlike|chatra|messenger.*chat|manychat|liveperson|kommunicate|botpress|voiceflow|chatbase/i;

function robotsRules(text) {
	const rules = [];
	let applies = false;
	let sawRuleInGroup = false;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/#.*/, '').trim();
		const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(line);
		if (!m) continue;
		const key = m[1].toLowerCase();
		if (key === 'user-agent') {
			if (sawRuleInGroup) {
				applies = false;
				sawRuleInGroup = false;
			}
			const ua = m[2].toLowerCase();
			if (ua === '*' || ua.includes('businesspreviewbot')) applies = true;
		} else {
			sawRuleInGroup = true;
			if (applies && key === 'disallow' && m[2]) rules.push(m[2]);
		}
	}
	return rules;
}

const allowed = (path, rules) => !rules.some((rule) => path.startsWith(rule.replace(/\*.*$/, '')));
const sameSite = (a, b) => a.replace(/^www\./, '') === b.replace(/^www\./, '');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function jsonLd($) {
	const out = [];
	$('script[type="application/ld+json"]').each((_, el) => {
		try {
			const data = JSON.parse($(el).contents().text());
			const items = Array.isArray(data) ? data : data['@graph'] ? data['@graph'] : [data];
			for (const item of items) if (item && typeof item === 'object') out.push(item);
		} catch {
			/* invalid JSON-LD is common; ignore it */
		}
	});
	return out;
}

function extract(html, pageUrl) {
	const $ = cheerio.load(html);
	const base = new URL(pageUrl);
	const links = [];
	const tel = new Set();
	const mail = new Set();
	const bookingLinks = new Set();
	let bookingText = false;
	$('a[href]').each((_, el) => {
		const href = String($(el).attr('href') || '').trim();
		const text = squash($(el).text()).slice(0, 80);
		if (/^tel:/i.test(href)) return void tel.add(href.slice(4).replace(/[^\d+]/g, ''));
		if (/^mailto:/i.test(href)) return void mail.add(href.slice(7).split('?')[0].toLowerCase());
		let abs;
		try {
			abs = new URL(href, base);
		} catch {
			return;
		}
		if (!/^https?:$/.test(abs.protocol)) return;
		if (BOOKING.test(abs.hostname + abs.pathname)) bookingLinks.add(abs.hostname);
		if (BOOK_TEXT.test(text)) bookingText = true;
		abs.hash = '';
		links.push({ url: abs.href, text, host: abs.hostname });
	});
	const scripts = $('script[src]').map((_, el) => $(el).attr('src')).get().join(' ') + ' ' + $('script:not([src])').text().slice(0, 50_000);
	const iframes = $('iframe[src]').map((_, el) => $(el).attr('src')).get().join(' ');
	const signals = {
		viewport: $('meta[name="viewport"]').length > 0,
		themeColor: $('meta[name="theme-color"]').attr('content') || '',
		ogImage: $('meta[property="og:image"]').attr('content') || '',
		icon: $('link[rel~="icon"]').attr('href') || $('link[rel="apple-touch-icon"]').attr('href') || '',
		siteName: $('meta[property="og:site_name"]').attr('content') || '',
		forms: $('form').filter((_, f) => $(f).find('input, textarea').length >= 2).length,
		bookingWidget: BOOKING.test(scripts + ' ' + iframes),
		bookingLinks: [...bookingLinks],
		bookingText,
		chatWidget: CHAT.test(scripts + ' ' + iframes),
		generator: $('meta[name="generator"]').attr('content') || '',
		copyrightYear: Math.max(0, ...[...$('footer').text().matchAll(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1]))),
	};
	const ld = jsonLd($);
	const title = squash($('title').first().text()).slice(0, 160);
	const description = squash($('meta[name="description"]').attr('content')).slice(0, 300);
	$('script, style, noscript, svg, iframe, template, link, meta').remove();
	$('[aria-hidden="true"]').remove();
	const headings = $('h1, h2, h3').map((_, el) => squash($(el).text())).get().filter(Boolean).slice(0, 30);
	// Keep line breaks between blocks so menus and price lists stay readable.
	$('br').replaceWith('\n');
	$('span, strong, em, b, i, small').each((_, el) => {
		$(el).append(' ');
	});
	$('p, li, h1, h2, h3, h4, h5, h6, tr, div, section, article, dt, dd, td, th, a, button, label, nav, header, footer').each((_, el) => {
		$(el).append('\n');
	});
	const text = ($('body').text() || '')
		.split('\n')
		.map(squash)
		.filter((line, i, arr) => line && line !== arr[i - 1])
		.join('\n')
		.slice(0, 8000);
	return { title, description, headings, text, links, tel: [...tel], mail: [...mail], signals, ld };
}

function score(link, home) {
	const url = new URL(link.url);
	const path = url.pathname.toLowerCase();
	const hay = `${path} ${link.text.toLowerCase()}`;
	let s = 0;
	for (const [re, weight] of USEFUL) if (re.test(hay)) s += weight;
	if (s === 0) return 0;
	const depth = path.split('/').filter(Boolean).length;
	s -= Math.max(0, depth - 2) * 2;
	if (/\/(blog|news|articles?|posts?)\//.test(path) || /\/20\d\d\//.test(path)) s -= 6;
	if (url.search) s -= 2;
	if (url.href === home) s = 0;
	return s;
}

const CONTACT_PAGE = /\b(contact|appointments?|book(ing)?|enquir(e|y|ies)|inquir(e|y|ies)|request|get[- ]in[- ]touch|reservations?)\b/i;
const PRICE_PAGE = /\b(fees?|pric(e|es|ing)|tariffs?|costs?|rates|menu)\b/i;
const PRICE_TEXT = /(?:[£$€]|CA\$|A\$|Rs\.?|PKR)\s?\d/;

/**
 * @param {string} rawUrl
 * @param {{maxPages?: number, fetchPage?: typeof defaultFetch, userAgent?: string}} [options]
 */
export async function readWebsite(rawUrl, { maxPages = 15, fetchPage = defaultFetch, userAgent } = {}) {
	const start = checkUrl(rawUrl);
	const opts = userAgent ? { userAgent } : {};
	let rules = [];
	try {
		const robots = await fetchPage(new URL('/robots.txt', start).href, { ...opts, timeoutMs: 6000, maxBytes: 200_000 });
		if (robots.status === 200 && !/html/i.test(robots.contentType)) rules = robotsRules(robots.html);
	} catch {
		/* no robots.txt is fine */
	}
	if (!allowed(start.pathname, rules)) throw new FetchError('This website asks automated readers not to visit that page.', 'robots');

	const home = await fetchPage(start.href, opts);
	if (home.status >= 400) throw new FetchError(`The website answered with an error (${home.status}).`, 'status');
	if (!home.html) throw new FetchError('That address is not a web page.', 'not_html');
	const homeUrl = new URL(home.url);
	const first = extract(home.html, home.url);
	if (first.text.length < 80 && first.links.length < 3) {
		throw new FetchError('The page has almost no readable text (it may be built only with JavaScript).', 'empty');
	}

	const seen = new Set([homeUrl.href]);
	const candidates = [];
	for (const link of first.links) {
		if (!sameSite(link.host, homeUrl.hostname) || SKIP.test(link.url) || seen.has(link.url)) continue;
		seen.add(link.url);
		const s = score(link, homeUrl.href);
		if (s > 0 && allowed(new URL(link.url).pathname, rules)) candidates.push({ ...link, score: s });
	}
	candidates.sort((a, b) => b.score - a.score);
	const picked = candidates.slice(0, Math.max(0, maxPages - 1));

	const pages = [{ url: home.url, ...first }];
	const queue = [...picked];
	const worker = async () => {
		while (queue.length) {
			const link = queue.shift();
			try {
				const res = await fetchPage(link.url, { ...opts, timeoutMs: 10_000 });
				if (res.status < 400 && res.html) pages.push({ url: res.url, ...extract(res.html, res.url) });
			} catch {
				/* one broken page should not stop the read */
			}
		}
	};
	await Promise.all([worker(), worker(), worker(), worker()]);

	const all = (key) => [...new Set(pages.flatMap((p) => p[key]))];
	const sig = pages.map((p) => p.signals);
	return {
		url: home.url,
		host: homeUrl.hostname.replace(/^www\./, ''),
		pages: pages.map((p) => ({ url: p.url, title: p.title, description: p.description, headings: p.headings, text: p.text })),
		ld: pages.flatMap((p) => p.ld).slice(0, 20),
		phones: all('tel').slice(0, 5),
		emails: all('mail').filter((e) => /@/.test(e)).slice(0, 5),
		signals: {
			https: homeUrl.protocol === 'https:',
			homeMs: home.ms,
			homeBytes: home.bytes,
			viewport: first.signals.viewport,
			themeColor: first.signals.themeColor,
			ogImage: first.signals.ogImage ? new URL(first.signals.ogImage, home.url).href : '',
			icon: first.signals.icon ? new URL(first.signals.icon, home.url).href : '',
			siteName: first.signals.siteName,
			generator: first.signals.generator,
			copyrightYear: Math.max(0, ...sig.map((s) => s.copyrightYear)),
			forms: sig.reduce((n, s) => n + s.forms, 0),
			bookingWidget: sig.some((s) => s.bookingWidget),
			bookingLinks: [...new Set(sig.flatMap((s) => s.bookingLinks))],
			bookingText: sig.some((s) => s.bookingText),
			chatWidget: sig.some((s) => s.chatWidget),
			clickToCall: all('tel').length > 0,
			pagesRead: pages.length,
			contactPage: pages.some((p) => CONTACT_PAGE.test(`${new URL(p.url).pathname} ${p.title}`)) || first.links.some((l) => sameSite(l.host, homeUrl.hostname) && CONTACT_PAGE.test(`${new URL(l.url).pathname} ${l.text || ''}`)),
			priceInfo: pages.some((p) => PRICE_PAGE.test(`${new URL(p.url).pathname} ${p.title}`) || PRICE_TEXT.test(p.text)) || first.links.some((l) => PRICE_PAGE.test(`${new URL(l.url).pathname} ${l.text || ''}`)),
		},
	};
}

/**
 * Build a "read" from text the admin pasted, for sites that block automated readers.
 * No signals are measured, so the website check is skipped for these previews.
 */
export function readPasted(rawUrl, rawText) {
	const text = String(rawText || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60_000);
	if (text.length < 150) throw new FetchError('Paste a bit more of their website text (at least a few sentences).', 'short');
	let url = '';
	let host = '';
	try {
		const u = checkUrl(rawUrl);
		url = u.href;
		host = u.hostname.replace(/^www\./, '');
	} catch {
		/* the address is optional here */
	}
	const phones = [...new Set(text.match(/(?:\+?\d[\d ()-]{8,}\d)/g) || [])].slice(0, 5);
	const emails = [...new Set(text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [])].slice(0, 5);
	return {
		url,
		host,
		pages: [{ url, title: 'Text pasted from the website', description: '', headings: [], text }],
		ld: [],
		phones,
		emails,
		signals: { manual: true, pagesRead: 0 },
	};
}

export const _test = { robotsRules, extract, score };
