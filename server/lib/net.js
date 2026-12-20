/**
 * Fetches public web pages safely: http(s) only, standard ports, no private or internal
 * addresses (checked on every connection, so DNS tricks and redirects can't reach them),
 * a time limit and a size limit.
 */

import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

export class FetchError extends Error {
	constructor(message, code) {
		super(message);
		this.code = code;
	}
}

/** True for loopback, private, link-local, carrier-grade NAT, multicast and other non-public ranges. */
export function isPrivateIp(ip) {
	if (net.isIPv4(ip)) {
		const [a, b] = ip.split('.').map(Number);
		return (
			a === 0 || a === 10 || a === 127 || a >= 224 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 192 && b === 0) ||
			(a === 198 && (b === 18 || b === 19))
		);
	}
	if (net.isIPv6(ip)) {
		const lower = ip.toLowerCase();
		if (lower === '::' || lower === '::1') return true;
		const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
		if (mapped) return isPrivateIp(mapped[1]);
		return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower) || lower.startsWith('64:ff9b:') || lower.startsWith('2001:db8');
	}
	return true;
}

function guardedLookup(hostname, options, callback) {
	const opts = typeof options === 'object' ? options : {};
	dns.lookup(hostname, { all: true }, (error, addresses) => {
		if (error) return callback(error);
		if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
			return callback(new FetchError('That address points to a private or internal network.', 'blocked'));
		}
		if (opts.all) return callback(null, addresses);
		return callback(null, addresses[0].address, addresses[0].family);
	});
}

export function checkUrl(raw) {
	let url;
	try {
		url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
	} catch {
		throw new FetchError('That is not a valid web address.', 'invalid');
	}
	if (!['http:', 'https:'].includes(url.protocol)) throw new FetchError('Only http and https addresses are allowed.', 'invalid');
	if (url.username || url.password) throw new FetchError('Addresses with a username or password are not allowed.', 'invalid');
	if (url.port && !['80', '443'].includes(url.port)) throw new FetchError('Only standard web ports are allowed.', 'invalid');
	if (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) && isPrivateIp(url.hostname.replace(/^\[|\]$/g, ''))) {
		throw new FetchError('That address points to a private or internal network.', 'blocked');
	}
	if (!url.hostname.includes('.') || /\.(local|internal|localhost)$/i.test(url.hostname)) {
		throw new FetchError('That is not a public website address.', 'invalid');
	}
	url.hash = '';
	return url;
}

function requestOnce(url, { timeoutMs, maxBytes, userAgent }) {
	return new Promise((resolve, reject) => {
		const lib = url.protocol === 'https:' ? https : http;
		const started = Date.now();
		const req = lib.request(
			url,
			{
				method: 'GET',
				lookup: guardedLookup,
				headers: {
					'User-Agent': userAgent,
					Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
					'Accept-Encoding': 'gzip, deflate, br',
					'Accept-Language': 'en-GB,en;q=0.9',
					'Upgrade-Insecure-Requests': '1',
				},
				timeout: timeoutMs,
			},
			(res) => {
				const status = res.statusCode || 0;
				if (status >= 300 && status < 400 && res.headers.location) {
					res.resume();
					resolve({ redirect: res.headers.location, status });
					return;
				}
				let stream = res;
				const enc = String(res.headers['content-encoding'] || '').toLowerCase();
				if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
				else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
				else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
				const chunks = [];
				let size = 0;
				stream.on('data', (chunk) => {
					size += chunk.length;
					if (size > maxBytes) {
						req.destroy();
						stream.destroy();
						resolve({ status, headers: res.headers, buffer: Buffer.concat(chunks), truncated: true, ms: Date.now() - started, bytes: size });
						return;
					}
					chunks.push(chunk);
				});
				stream.on('end', () => resolve({ status, headers: res.headers, buffer: Buffer.concat(chunks), ms: Date.now() - started, bytes: size }));
				stream.on('error', (error) => reject(new FetchError(`Could not read the page (${error.message}).`, 'read')));
			},
		);
		req.on('timeout', () => req.destroy(new FetchError('The website took too long to answer.', 'timeout')));
		req.on('error', (error) => reject(error instanceof FetchError ? error : new FetchError(friendly(error), error.code === 'blocked' ? 'blocked' : 'network')));
		req.end();
	});
}

function friendly(error) {
	if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') return 'That website could not be found. Check the address.';
	if (error.code === 'ECONNREFUSED') return 'The website refused the connection.';
	if (/certificate|SSL|TLS/i.test(error.message)) return 'The website has a security certificate problem.';
	return `Could not reach the website (${error.code || error.message}).`;
}

function decode(buffer, contentType = '') {
	const charset = /charset=([\w-]+)/i.exec(contentType)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(buffer.subarray(0, 2048).toString('latin1'))?.[1] || 'utf-8';
	try {
		return new TextDecoder(charset.toLowerCase()).decode(buffer);
	} catch {
		return new TextDecoder('utf-8').decode(buffer);
	}
}

/**
 * Fetch one page, following up to 5 redirects (each checked again).
 * @returns {Promise<{url: string, status: number, contentType: string, html: string, ms: number, bytes: number, redirected: boolean}>}
 */
export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchPage(raw, { timeoutMs = 12_000, maxBytes = 2_000_000, userAgent = BROWSER_UA } = {}) {
	let url = checkUrl(raw);
	let totalMs = 0;
	for (let hop = 0; hop <= 5; hop += 1) {
		const res = await requestOnce(url, { timeoutMs, maxBytes, userAgent });
		totalMs += res.ms || 0;
		if (res.redirect) {
			url = checkUrl(new URL(res.redirect, url).href);
			continue;
		}
		const contentType = String(res.headers['content-type'] || '');
		return {
			url: url.href,
			status: res.status,
			contentType,
			html: /html|text\/plain|xml/i.test(contentType) || !contentType ? decode(res.buffer, contentType) : '',
			ms: totalMs,
			bytes: res.bytes,
			redirected: hop > 0,
		};
	}
	throw new FetchError('The website redirected too many times.', 'redirects');
}
