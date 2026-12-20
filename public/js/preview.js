import { Call } from './call.js';

const slug = location.pathname.split('/').filter(Boolean)[1] || '';
const token = localStorage.getItem('bpb.token') || '';
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
const api = async (path, body) => {
	const res = await fetch(path, {
		method: body ? 'POST' : 'GET',
		headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
		body: body ? JSON.stringify(body) : undefined,
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
	return data;
};

function hexToRgb(hex) {
	const n = Number.parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const luminance = ([r, g, b]) => {
	const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const shade = ([r, g, b], k) => `#${[r, g, b].map((c) => Math.max(0, Math.min(255, Math.round(c * k))).toString(16).padStart(2, '0')).join('')}`;

function applyBrand(color) {
	let hex = /^#[0-9a-f]{6}$/i.test(color) ? color : '#1f6feb';
	let rgb = hexToRgb(hex);
	// Very light or very dark brand colours make poor backgrounds: fall back to a deeper tone.
	if (luminance(rgb) > 0.6) hex = shade(rgb, 0.55);
	if (luminance(hexToRgb(hex)) < 0.02) hex = '#2b3a55';
	rgb = hexToRgb(hex);
	const root = document.documentElement.style;
	root.setProperty('--brand', hex);
	root.setProperty('--brand-deep', shade(rgb, 0.62));
	root.setProperty('--brand-ink', luminance(rgb) > 0.45 ? '#111a24' : '#ffffff');
}

function fill(field, value) {
	document.querySelectorAll(`[data-f="${field}"]`).forEach((n) => {
		n.textContent = value;
	});
}

const FIX = {
	booking: (p) => (p.canBook ? `${p.assistantName} can take ${p.bookingNoun} bookings 24/7, by chat or voice.` : `${p.assistantName} collects ${p.leadNoun}s day and night.`),
	chat: (p) => `${p.assistantName} answers questions instantly, evenings and weekends included.`,
	form: (p) => `${p.assistantName} collects enquiries with the details your team needs.`,
	call: () => 'Quick fix: make the phone number tap-to-call.',
	mobile: () => 'Fixed in a mobile-friendly website refresh.',
	speed: () => 'Fixed with optimised images and modern hosting.',
	fresh: () => 'A light refresh keeps the site looking current.',
	https: () => 'A free security certificate fixes this.',
	prices: (p) => `${p.assistantName} can share guide prices from the list you approve.`,
	hours: (p) => `${p.assistantName} always knows your hours, holidays included.`,
};

function render(p) {
	applyBrand(p.color);
	document.title = `${p.assistantName} for ${p.name} · AI assistant preview`;
	const host = (() => {
		try {
			return new URL(p.website).hostname.replace(/^www\./, '');
		} catch {
			return 'your website';
		}
	})();
	fill('name', p.name);
	fill('namePossessive', /s$/i.test(p.name) ? `${p.name}'` : `${p.name}'s`);
	fill('assistant', p.assistantName);
	fill('assistantInitial', p.assistantName.charAt(0).toUpperCase());
	fill('role', p.role);
	fill('host', host);
	fill('ownerName', p.owner.name || 'the developer');
	const expires = p.expiresAt ? `This preview expires on ${new Date(p.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.` : '';
	fill('expires', expires);
	document.querySelectorAll('[data-f="websiteLink"]').forEach((a) => {
		a.textContent = host;
		a.href = p.website;
	});

	const mark = $('mark');
	mark.textContent = p.name.charAt(0).toUpperCase();
	if (p.logo) {
		const img = new Image();
		img.alt = '';
		img.referrerPolicy = 'no-referrer';
		img.onload = () => {
			if (img.naturalWidth >= 40) {
				mark.textContent = '';
				mark.append(img);
			}
		};
		img.src = p.logo;
	}

	const does = p.canBook ? `books ${p.bookingNoun === 'table' ? 'tables' : `${p.bookingNoun}s`}` : `takes ${p.leadNoun}s`;
	$('lead').textContent = `${p.assistantName} answers your ${p.people} by chat or phone, 24/7, ${does}, and knows your services, prices and hours. Try it below: this version was trained on your own website.`;
	const points = $('points');
	for (const text of [`Answers questions about ${p.name} in seconds`, p.canBook ? `Checks a calendar and ${does} while they talk` : `Collects ${p.leadNoun}s with every detail your team needs`, 'Speaks naturally and replies in the customer’s language']) points.append(el('li', '', text));
	if (!p.canBook) {
		$('step3Title').textContent = `${p.leadNoun.charAt(0).toUpperCase()}${p.leadNoun.slice(1)}s go to your team`;
	}

	// What the assistant knows
	const knows = $('knows');
	if (p.services.length) {
		const card = el('div', 'card');
		card.append(el('h3', '', p.niche === 'restaurant' ? 'Menu' : 'Services and prices'));
		const ul = el('ul');
		for (const s of p.services.slice(0, 7)) {
			const li = el('li');
			li.append(el('span', '', s.name), el('span', '', s.price || ''));
			ul.append(li);
		}
		card.append(ul);
		knows.append(card);
	}
	const info = el('div', 'card');
	info.append(el('h3', '', 'Hours and contact'));
	const iul = el('ul');
	if (p.hours) for (const line of p.hours.split('; ').slice(0, 7)) {
		const [day, rest] = line.split(': ');
		const li = el('li');
		li.append(el('span', '', day), el('span', '', rest));
		iul.append(li);
	}
	if (!p.hours) iul.append(el('li', '', 'Opening hours were not listed on the website.'));
	info.append(iul);
	if (p.address || p.phone) info.append(el('p', '', [p.address, p.phone].filter(Boolean).join(' · ')));
	info.querySelector('p')?.style.setProperty('margin-top', '12px');
	knows.append(info);
	if (p.faqs.length) {
		const card = el('div', 'card card--faq');
		card.append(el('h3', '', 'Questions it can answer'));
		const ul = el('ul');
		for (const f of p.faqs.slice(0, 4)) {
			const li = el('li');
			li.append(el('span', 'q', f.q), el('span', 'a', f.a));
			ul.append(li);
		}
		card.append(ul);
		knows.append(card);
	}

	// Website check
	const list = $('findings');
	if (!p.findings.length) $('checkSection').hidden = true;
	const improve = p.findings.filter((f) => !f.good);
	$('ideasTitle').textContent = improve.length ? `${improve.length} ${improve.length === 1 ? 'idea' : 'ideas'} for your website` : 'Your website is in good shape';
	for (const f of p.findings) {
		const li = el('li', `finding ${f.good ? 'finding--good' : 'finding--improve'}`);
		li.append(el('span', 'finding__icon', f.good ? '✓' : '!'));
		const body = el('div');
		body.append(el('b', '', f.title), el('span', '', f.detail));
		if (!f.good && FIX[f.id]) body.append(el('em', '', FIX[f.id](p)));
		li.append(body);
		list.append(li);
	}

	// Contact links
	const links = $('ctaLinks');
	const add = (href, label, solid) => {
		const a = el('a', `btn ${solid ? 'btn--light' : 'btn--ghost'}`, label);
		a.href = href;
		if (/^https?:/.test(href)) {
			a.target = '_blank';
			a.rel = 'noopener';
		}
		links.append(a);
	};
	if (p.owner.email) add(`mailto:${p.owner.email}?subject=${encodeURIComponent(`${p.assistantName} for ${p.name}`)}`, 'Email me', true);
	if (p.owner.linkedin) add(p.owner.linkedin, 'Message on LinkedIn', !p.owner.email);
	if (p.owner.fiverr) add(p.owner.fiverr, 'View on Fiverr', false);

	setupChat(p);
	setupCall(p);
}

// ---------- chat ----------
function setupChat(p) {
	const log = $('log');
	const history = [];
	const say = (cls, text) => {
		const m = el('div', `msg ${cls}`, text);
		log.append(m);
		log.scrollTop = log.scrollHeight;
		return m;
	};
	say('msg--bot', `Hi! I'm ${p.assistantName}, the AI assistant for ${p.name}. Ask me anything about ${p.name}${p.canBook ? `, or I can help you book ${p.bookingNoun === 'appointment' ? 'an appointment' : `a ${p.bookingNoun}`}` : ''}.`);
	const starters = $('starters');
	for (const s of p.starters) {
		const b = el('button', '', s);
		b.type = 'button';
		b.onclick = () => send(s);
		starters.append(b);
	}
	const form = $('chatForm');
	const input = $('chatInput');
	let busy = false;
	async function send(text) {
		text = text.trim();
		if (!text || busy) return;
		busy = true;
		form.querySelector('button').disabled = true;
		starters.hidden = true;
		say('msg--me', text);
		input.value = '';
		const typing = el('div', 'msg msg--bot typing');
		typing.innerHTML = '<span></span><span></span><span></span>';
		log.append(typing);
		log.scrollTop = log.scrollHeight;
		try {
			const data = await api(`/api/p/${slug}/chat`, { message: text, history });
			typing.remove();
			for (const a of data.actions || []) {
				if (a.tool === 'check_availability' && a.result.day) say('msg--action', `✓ Checked the calendar for ${a.result.day}`);
				if (a.tool === 'book' && a.result.booked) say('msg--action', `✓ Booked ${a.result.day} at ${a.result.time} · ${a.result.reference}`);
				if (a.tool === 'cancel_booking' && a.result.cancelled) say('msg--action', `✓ Cancelled ${a.result.reference}`);
				if (a.tool === 'take_message' && a.result.saved) say('msg--action', '✓ Message passed to the team');
			}
			say('msg--bot', data.reply);
			history.push({ role: 'user', text }, { role: 'assistant', text: data.reply });
		} catch (error) {
			typing.remove();
			say('msg--note', error.message);
		} finally {
			busy = false;
			form.querySelector('button').disabled = false;
			input.focus({ preventScroll: true });
		}
	}
	form.onsubmit = (e) => {
		e.preventDefault();
		send(input.value);
	};
	$('chatJump').onclick = () => setTimeout(() => input.focus({ preventScroll: true }), 350);
}

// ---------- voice call ----------
function setupCall(p) {
	const talk = $('talkBtn');
	if (!p.voice) {
		talk.hidden = true;
		return;
	}
	const overlay = $('call');
	const state = $('callState');
	const time = $('callTime');
	const transcript = $('transcript');
	const orb = $('orb');
	const mute = $('muteBtn');
	let lastRole = '';
	let lastLine = null;
	const line = (role, text) => {
		if (role === lastRole && lastLine) {
			lastLine.lastChild.textContent += text;
		} else {
			lastLine = el('p');
			lastLine.append(el('span', 'who', role === 'caller' ? 'You: ' : `${p.assistantName}: `), el('span', '', text));
			transcript.append(lastLine);
			lastRole = role;
		}
		transcript.scrollTop = transcript.scrollHeight;
	};
	const note = (text) => {
		transcript.append(el('p', 'tool', text));
		lastRole = '';
		transcript.scrollTop = transcript.scrollHeight;
	};
	const call = new Call({
		slug,
		onState: (s, detail) => {
			state.textContent = { starting: 'Starting…', connecting: 'Connecting…', live: 'Connected · speak any time', ending: 'Ending…', ended: detail?.message || 'Call ended' }[s] || s;
			if (s === 'ended') {
				mute.disabled = true;
				$('endBtn').textContent = 'Close';
			}
		},
		onLevel: ({ ava, caller, seconds }) => {
			const level = Math.max(ava, caller * 0.6);
			orb.style.boxShadow = `0 0 0 ${Math.round(level * 34)}px color-mix(in srgb, var(--brand) 35%, transparent)`;
			time.textContent = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
		},
		onEvent: (msg) => {
			if (msg.type === 'transcript') line(msg.role, msg.text);
			if (msg.type === 'tool' && msg.phase === 'done') {
				if (msg.name === 'check_availability' && msg.result.day) note(`✓ Checked the calendar for ${msg.result.day}`);
				if (msg.name === 'book' && msg.result.booked) note(`✓ Booked ${msg.result.day} at ${msg.result.time} · ${msg.result.reference}`);
				if (msg.name === 'take_message' && msg.result.saved) note('✓ Message passed to the team');
			}
			if (msg.type === 'time_left') note(`${msg.seconds} seconds left on this demo call`);
		},
	});
	talk.onclick = () => {
		transcript.textContent = '';
		lastRole = '';
		mute.disabled = false;
		mute.setAttribute('aria-pressed', 'false');
		mute.textContent = 'Mute';
		$('endBtn').textContent = 'End';
		time.textContent = '0:00';
		overlay.hidden = false;
		call.start();
	};
	mute.onclick = () => {
		const on = mute.getAttribute('aria-pressed') !== 'true';
		call.setMuted(on);
		mute.setAttribute('aria-pressed', String(on));
		mute.textContent = on ? 'Unmute' : 'Mute';
	};
	$('endBtn').onclick = () => {
		if (call.state === 'ended' || call.state === 'idle') overlay.hidden = true;
		else call.hangUp();
	};
}

(async () => {
	try {
		const { preview } = await api(`/api/p/${slug}`);
		render(preview);
		$('loading').hidden = true;
		$('page').hidden = false;
		if (!token) api(`/api/p/${slug}/open`, {}).catch(() => {});
	} catch {
		$('loading').hidden = true;
		$('missing').hidden = false;
	}
})();
