/**
 * Date helpers that work in a business's own time zone, whatever zone the server runs in.
 * Dates are 'YYYY-MM-DD' strings and times are 'HH:MM' (24h) in local time.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

export function validTimeZone(tz) {
	if (typeof tz !== 'string' || !tz) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/** Current local date and time in `timeZone`. */
export function localNow(now = new Date(), timeZone = 'UTC') {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
			.formatToParts(now)
			.map((p) => [p.type, p.value]),
	);
	const date = `${parts.year}-${parts.month}-${parts.day}`;
	const time = `${parts.hour}:${parts.minute}`;
	return { date, time, minutes: toMinutes(time) };
}

export function isDate(value) {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const [y, m, d] = value.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d));
	return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const isTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function weekday(date) {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const weekdayName = (date) => WEEKDAYS[weekday(date)];
export const DAY_NAMES = WEEKDAYS;

export function addDays(date, days) {
	const [y, m, d] = date.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d + days));
	return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function toMinutes(time) {
	const [h, m] = time.split(':').map(Number);
	return h * 60 + m;
}

export const fromMinutes = (total) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;

/** "Tuesday 24 November" */
export function spokenDate(date) {
	const [, m, d] = date.split('-').map(Number);
	return `${weekdayName(date)} ${d} ${MONTHS[m - 1]}`;
}

/** "2:30pm", "9am" */
export function spokenTime(time) {
	const [h, m] = time.split(':').map(Number);
	const suffix = h >= 12 ? 'pm' : 'am';
	const h12 = h % 12 === 0 ? 12 : h % 12;
	return m ? `${h12}:${pad(m)}${suffix}` : `${h12}${suffix}`;
}
