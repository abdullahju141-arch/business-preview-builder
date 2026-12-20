/**
 * The website check: plain-language findings from what the reader saw, plus a few from
 * the AI profile (prices, hours). Only states what was actually observed.
 */

import { niche } from './niches.js';

export function websiteFindings(read, profile = {}, now = new Date()) {
	const s = read.signals || {};
	const who = niche(profile.niche).people;
	const out = [];
	const add = (id, good, title, detail) => out.push({ id, good, title, detail });

	if (s.viewport) add('mobile', true, 'Set up for phones', 'The site tells phones how to scale it, so it should fit small screens.');
	else add('mobile', false, 'May not fit phone screens', `The site is missing the mobile setting most ${who} rely on, so pages may appear tiny or zoomed out on a phone.`);

	const bookingVia = (s.bookingLinks || [])[0];
	if (s.bookingWidget || bookingVia) add('booking', true, 'Online booking or ordering', bookingVia ? `${capital(who)} can book or order online through ${bookingVia}.` : `${capital(who)} can book or order online.`);
	else if (s.bookingText) add('booking', false, 'Booking still leads to a form or a call', `There are "book" buttons, but no online calendar, so ${who} still wait for a reply or a call back.`);
	else add('booking', false, 'No way to book online', `${capital(who)} have to call or email during opening hours to book or order.`);

	if (s.chatWidget) add('chat', true, 'Live chat on the site', 'Visitors can ask questions through a chat window.');
	else add('chat', false, 'Nothing answers questions after hours', `When the phone isn't answered, ${who} who visit in the evening or at weekends get no reply until the next working day.`);

	if (s.clickToCall) add('call', true, 'Tap-to-call phone number', 'Phone visitors can call with one tap.');
	else add('call', false, 'Phone number is not tap-to-call', 'On a phone, visitors have to copy the number by hand to call.');

	if (!s.https) add('https', false, 'Not marked as secure', 'The site does not use https, so browsers may show "Not secure" next to the address.');

	if (s.homeMs >= 3500 || s.homeBytes >= 3_500_000) {
		add('speed', false, 'Homepage loads slowly', `The homepage took about ${(s.homeMs / 1000).toFixed(1)} seconds to download when checked${s.homeBytes >= 3_500_000 ? ` and is ${(s.homeBytes / 1_000_000).toFixed(1)} MB` : ''}. Slow pages lose visitors, especially on mobile data.`);
	} else if (s.homeMs && s.homeMs < 1500) add('speed', true, 'Homepage downloads quickly', 'The homepage downloaded in under 1.5 seconds when checked.');

	if (s.forms === 0 && !s.contactPage && !/form/i.test(profile.bookingMethod || '')) add('form', false, 'No enquiry form', `There is no form for ${who} to send a question or request, so every enquiry depends on the phone or email.`);

	const year = now.getUTCFullYear();
	if (s.copyrightYear && s.copyrightYear <= year - 3) add('fresh', false, 'Site may look out of date', `The footer says © ${s.copyrightYear}, which can make ${who} wonder whether the details are still current.`);

	if (profile.services?.length && !profile.services.some((x) => x.price) && !s.priceInfo && !s.manual) add('prices', false, 'No prices shown', `${capital(who)} often want a rough price before they get in touch; none were found on the site.`);
	if (profile.hours && !profile.hours.length) add('hours', false, 'Opening hours are hard to find', 'No clear opening hours were found on the pages checked.');

	return out;
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
