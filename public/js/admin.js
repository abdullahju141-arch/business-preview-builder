const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
let token = localStorage.getItem('bpb.token') || '';
let niches = [];
let current = null;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

async function api(path, { method = 'GET', body } = {}) {
	const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
	const data = await res.json().catch(() => ({}));
	if (res.status === 401 && !path.endsWith('/login')) {
		logout();
		throw new Error('Please sign in again.');
	}
	if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
	return data;
}

function toast(text) {
	const t = $('toast');
	t.textContent = text;
	t.hidden = false;
	clearTimeout(toast.timer);
	toast.timer = setTimeout(() => (t.hidden = true), 2600);
}

const ago = (d) => {
	if (!d) return '';
	const s = (Date.now() - new Date(d)) / 1000;
	if (s < 90) return 'just now';
	if (s < 5400) return `${Math.round(s / 60)} min ago`;
	if (s < 129600) return `${Math.round(s / 3600)} h ago`;
	return `${Math.round(s / 86400)} days ago`;
};
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

function logout() {
	token = '';
	localStorage.removeItem('bpb.token');
	$('app').hidden = true;
	$('login').hidden = false;
}

$('loginForm').onsubmit = async (e) => {
	e.preventDefault();
	$('loginError').textContent = '';
	try {
		const { token: t } = await api('/api/admin/login', { method: 'POST', body: { password: $('password').value } });
		token = t;
		localStorage.setItem('bpb.token', t);
		start();
	} catch (error) {
		$('loginError').textContent = error.message;
	}
};
$('logout').onclick = logout;

// ---------- list ----------
async function loadList() {
	const { previews, ai } = await api('/api/admin/previews');
	$('aiState').textContent = ai ? '' : 'AI is off: set GEMINI_API_KEY';
	$('count').textContent = `${previews.length} total`;
	$('empty').hidden = previews.length > 0;
	const rows = $('rows');
	rows.textContent = '';
	for (const p of previews) {
		const tr = el('tr');
		const expired = p.expiresAt && new Date(p.expiresAt) < new Date();
		const name = el('td');
		name.append(el('strong', '', p.name || p.url), el('small', '', `${(niches.find((n) => n.id === p.niche) || {}).label || p.niche} · ${p.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`));
		const status = el('td');
		status.append(el('span', `pill ${expired ? 'pill--expired' : p.status === 'live' ? 'pill--live' : ''}`, expired ? 'expired' : p.status));
		const opened = el('td');
		if (p.stats.opens) {
			opened.append(el('span', `pill ${Date.now() - new Date(p.lastOpenedAt) < 86400000 ? 'pill--hot' : ''}`, `${p.stats.opens}× opened`), el('small', '', `last ${ago(p.lastOpenedAt)}`));
		} else opened.append(el('small', '', p.status === 'live' ? 'not opened yet' : '—'));
		const act = el('td', '', [p.stats.chats && `${p.stats.chats} chats`, p.stats.calls && `${p.stats.calls} calls`, p.stats.bookings && `${p.stats.bookings} bookings`, p.stats.messages && `${p.stats.messages} messages`].filter(Boolean).join(' · ') || '—');
		const exp = el('td', '', date(p.expiresAt));
		const btns = el('td');
		const edit = el('button', 'link', 'Edit');
		edit.onclick = () => openEditor(p.id);
		const copy = el('button', 'link', 'Copy link');
		copy.style.marginLeft = '10px';
		copy.onclick = () => navigator.clipboard.writeText(p.link).then(() => toast('Link copied'));
		btns.append(edit, copy);
		tr.append(name, status, opened, act, exp, btns);
		rows.append(tr);
	}
}

async function createPreview(text) {
	const btn = $('newBtn');
	const pbtn = $('pasteBtn');
	btn.disabled = pbtn.disabled = true;
	const steps = text
		? ['Reading the pasted text…', 'Building the business profile with AI…', 'Almost there…']
		: ['Reading the website…', 'Reading the most useful pages…', 'Building the business profile with AI…', 'Checking the website…', 'Almost there…'];
	let i = 0;
	$('newStatus').textContent = steps[0];
	const timer = setInterval(() => ($('newStatus').textContent = steps[Math.min(++i, steps.length - 1)]), 7000);
	try {
		const body = { url: $('newUrl').value, niche: $('newNiche').value };
		if (text) body.text = text;
		const res = await fetch('/api/admin/previews', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
		const data = await res.json().catch(() => ({}));
		if (res.status === 401) {
			logout();
			throw new Error('Please sign in again.');
		}
		if (!res.ok) {
			if (data.canPaste) $('pasteBox').hidden = false;
			throw new Error(data.error || `Error ${res.status}`);
		}
		$('newUrl').value = '';
		$('pasteText').value = '';
		$('pasteBox').hidden = true;
		$('newStatus').textContent = '';
		openEditor(data.preview.id);
	} catch (error) {
		$('newStatus').textContent = error.message;
	} finally {
		clearInterval(timer);
		btn.disabled = pbtn.disabled = false;
	}
}

$('newForm').onsubmit = (e) => {
	e.preventDefault();
	createPreview('');
};
$('pasteBtn').onclick = () => createPreview($('pasteText').value);

// ---------- editor ----------
const trimJoin = (parts) => {
	const out = parts.map((x) => String(x ?? ''));
	while (out.length > 1 && !out.at(-1)) out.pop();
	return out.join(' | ');
};
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const pipes = (l) => l.split('|').map((x) => x.trim());

function field(label, key, value, { full = false, type = 'text', rows = 0, help = '' } = {}) {
	const wrap = el('label', full ? 'full' : '', label);
	const input = rows ? el('textarea') : el('input');
	if (rows) input.rows = rows;
	else input.type = type;
	input.value = value ?? '';
	input.dataset.key = key;
	wrap.append(input);
	if (help) wrap.append(el('small', 'muted', help));
	return wrap;
}

function renderFields(p) {
	const box = $('fields');
	box.textContent = '';
	const nicheSel = el('label', '', 'Niche');
	const sel = el('select');
	sel.dataset.key = 'niche';
	for (const n of niches) {
		const o = el('option', '', n.label);
		o.value = n.id;
		o.selected = n.id === p.niche;
		sel.append(o);
	}
	nicheSel.append(sel);
	box.append(
		field('Business name', 'name', p.name),
		field('Assistant name', 'assistantName', p.assistantName),
		nicheSel,
		field('Brand colour', 'color', p.color, { type: 'color' }),
		field('Tagline', 'tagline', p.tagline, { full: true }),
		field('Summary', 'summary', p.summary, { full: true, rows: 2 }),
		field('Address', 'address', p.address, { full: true }),
		field('City', 'city', p.city),
		field('Country', 'country', p.country),
		field('Phone', 'phone', p.phone),
		field('Email', 'email', p.email),
		field('Time zone', 'timezone', p.timezone, { help: 'e.g. Europe/London, America/Chicago' }),
		field('How booking works today', 'bookingMethod', p.bookingMethod),
	);
	const hours = el('div', 'full');
	hours.append(el('label', '', 'Opening hours (leave all closed if the website does not list them)'));
	const grid = el('div', 'hours');
	for (const d of [1, 2, 3, 4, 5, 6, 0]) {
		const span = p.hours.find((h) => h.day === d);
		const open = el('input');
		open.type = 'time';
		open.value = span?.open || '09:00';
		open.dataset.day = d;
		open.dataset.part = 'open';
		const close = el('input');
		close.type = 'time';
		close.value = span?.close || '17:00';
		close.dataset.day = d;
		close.dataset.part = 'close';
		const shut = el('label');
		const box2 = el('input');
		box2.type = 'checkbox';
		box2.checked = !span;
		box2.dataset.day = d;
		box2.dataset.part = 'closed';
		shut.append(box2, 'Closed');
		grid.append(el('span', '', DAYS[d]), open, close, shut);
	}
	hours.append(grid);
	box.append(
		hours,
		field('Hours note', 'hoursNote', p.hoursNote, { full: true }),
		field('Services, products or menu', 'services', p.services.map((s) => trimJoin([s.name, s.price, s.minutes || '', s.description])).join('\n'), { full: true, rows: 7, help: 'One per line: Name | Price | Minutes | Description' }),
		field('Questions and answers', 'faqs', p.faqs.map((f) => `${f.q} | ${f.a}`).join('\n'), { full: true, rows: 6, help: 'One per line: Question | Answer' }),
		field('Team', 'team', p.team.map((t) => `${t.name} | ${t.role}`).join('\n'), { full: true, rows: 3, help: 'One per line: Name | Role' }),
		field('Areas served', 'areasServed', p.areasServed.join(', '), { full: true }),
		field('Policies', 'policies', p.policies.join('\n'), { full: true, rows: 3, help: 'One per line' }),
		field('Logo image URL', 'logo', p.logo, { full: true }),
	);
}

function readFields() {
	const get = (k) => document.querySelector(`#fields [data-key="${k}"]`)?.value ?? '';
	const hours = [];
	for (const d of [0, 1, 2, 3, 4, 5, 6]) {
		if (document.querySelector(`#fields [data-day="${d}"][data-part="closed"]`).checked) continue;
		hours.push({ day: d, open: document.querySelector(`#fields [data-day="${d}"][data-part="open"]`).value, close: document.querySelector(`#fields [data-day="${d}"][data-part="close"]`).value });
	}
	return {
		name: get('name'),
		assistantName: get('assistantName'),
		niche: get('niche'),
		color: get('color'),
		tagline: get('tagline'),
		summary: get('summary'),
		address: get('address'),
		city: get('city'),
		country: get('country'),
		phone: get('phone'),
		email: get('email'),
		timezone: get('timezone'),
		bookingMethod: get('bookingMethod'),
		hours,
		hoursNote: get('hoursNote'),
		services: lines(get('services')).map((l) => {
			const [name, price = '', minutes = '', description = ''] = pipes(l);
			return { name, price, minutes: Number.parseInt(minutes, 10) || 0, description };
		}),
		faqs: lines(get('faqs')).map((l) => {
			const [q, ...a] = pipes(l);
			return { q, a: a.join(' | ') };
		}),
		team: lines(get('team')).map((l) => {
			const [name, role = ''] = pipes(l);
			return { name, role };
		}),
		areasServed: get('areasServed').split(',').map((x) => x.trim()).filter(Boolean),
		policies: lines(get('policies')),
		logo: get('logo'),
	};
}

function outreach(p) {
	const prof = p.profile;
	const first = (prof.team.find((t) => /owner|principal|director|founder|manager|partner/i.test(t.role)) || prof.team[0] || {}).name?.split(' ').slice(0, 2).join(' ');
	const issue = p.findings.find((f) => !f.good && !f.hidden);
	const n = (niches.find((x) => x.id === prof.niche) || {}).id;
	const does = { clinic: 'book an appointment', salon: 'book an appointment', fitness: 'book an intro session', restaurant: 'reserve a table', realestate: 'book a viewing or valuation', professional: 'book a consultation', homeservices: 'take a quote request', retail: 'answer product and delivery questions', other: 'take a booking' }[n] || 'take a booking';
	return `Hi ${first || '[Name]'}, thanks for connecting. I made something for ${prof.name}: an AI assistant trained on your website. It knows your services, hours and prices, and can ${does} by chat or voice.

Try it here (30 seconds): ${p.link}

${p.findings.length ? `The same page has a few quick ideas for your website${issue ? ` (for example: ${issue.title.toLowerCase()})` : ''}. ` : ''}It's a free preview using only your public website. Would something like this help with [the enquiries you get after hours]?`;
}

function renderEditor(data) {
	const p = data.preview;
	current = p;
	$('listView').hidden = true;
	$('editView').hidden = false;
	window.scrollTo(0, 0);
	const expired = p.expiresAt && new Date(p.expiresAt) < new Date();
	$('editStatus').textContent = p.status === 'live' && !expired ? `Live until ${date(p.expiresAt)}. Changes you save show on the preview straight away.` : expired ? 'This preview has expired. Publish again to give it another 14 days.' : 'Draft: only you can see it. Check the profile, then publish.';
	$('publish').textContent = p.status === 'live' && !expired ? 'Save' : 'Save and publish';
	$('save').hidden = p.status === 'live' && !expired;
	$('openPreview').href = `/p/${p.slug}`;
	renderFields(p.profile);
	const list = $('findings');
	list.textContent = '';
	for (const f of p.findings) {
		const li = el('li');
		const label = el('label');
		const box = el('input');
		box.type = 'checkbox';
		box.checked = !f.hidden;
		box.dataset.id = f.id;
		const text = el('span', '', `${f.good ? '✓' : '!'} ${f.title}`);
		text.append(el('small', '', f.detail));
		label.append(box, text);
		li.append(label);
		list.append(li);
	}
	const pages = $('pages');
	pages.textContent = '';
	for (const pg of p.pagesRead || []) {
		const li = el('li');
		const a = el('a', '', pg.title || pg.url);
		a.href = pg.url;
		a.target = '_blank';
		a.rel = 'noopener noreferrer';
		li.append(a);
		pages.append(li);
	}
	const act = $('activity');
	act.textContent = '';
	const s = p.stats || {};
	act.append(el('p', '', `${s.opens || 0} opens${p.firstOpenedAt ? ` (first ${ago(p.firstOpenedAt)}, last ${ago(p.lastOpenedAt)})` : ''} · ${s.chats || 0} chats · ${s.calls || 0} calls`));
	if (data.bookings?.length || data.messages?.length) {
		const ul = el('ul');
		for (const b of data.bookings || []) ul.append(el('li', '', `${b.status === 'booked' ? 'Booking' : 'Cancelled'}: ${b.date} ${b.time}, ${b.name} (${b.source})`));
		for (const m of data.messages || []) ul.append(el('li', '', `Message from ${m.name || 'someone'}: ${m.message}`));
		act.append(ul);
	}
	$('outreachBox').hidden = p.status !== 'live' || expired;
	$('message').value = outreach(p);
}

async function openEditor(id) {
	try {
		renderEditor(await api(`/api/admin/previews/${id}`));
		history.replaceState(null, '', `/admin#${id}`);
	} catch (error) {
		toast(error.message);
	}
}

async function save(publish) {
	const hiddenFindings = [...document.querySelectorAll('#findings input')].filter((b) => !b.checked).map((b) => b.dataset.id);
	try {
		await api(`/api/admin/previews/${current.id}`, { method: 'PUT', body: { profile: readFields(), hiddenFindings } });
		if (publish) await api(`/api/admin/previews/${current.id}/publish`, { method: 'POST' });
		await openEditor(current.id);
		toast(publish ? 'Saved and published' : 'Saved');
	} catch (error) {
		toast(error.message);
	}
}
$('save').onclick = () => save(false);
$('publish').onclick = () => save(true);
$('back').onclick = () => {
	$('editView').hidden = true;
	$('listView').hidden = false;
	history.replaceState(null, '', '/admin');
	loadList();
};
$('delete').onclick = async () => {
	if (!confirm(`Delete the preview for ${current.name}? The link will stop working.`)) return;
	await api(`/api/admin/previews/${current.id}`, { method: 'DELETE' });
	$('back').click();
	toast('Deleted');
};
$('copyMessage').onclick = () => navigator.clipboard.writeText($('message').value).then(() => toast('Message copied'));
$('copyLink').onclick = () => navigator.clipboard.writeText(current.link).then(() => toast('Link copied'));

async function start() {
	$('login').hidden = true;
	$('app').hidden = false;
	if (!niches.length) {
		niches = (await api('/api/niches')).niches;
		for (const n of niches) {
			const o = el('option', '', n.label);
			o.value = n.id;
			$('newNiche').append(o);
		}
	}
	const id = location.hash.slice(1);
	if (id) openEditor(id);
	else loadList();
}

if (token) start().catch(() => logout());
else $('login').hidden = false;
