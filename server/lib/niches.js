/**
 * Niche templates: how the assistant behaves and what it can do for each kind of business.
 */

export const NICHES = {
	clinic: {
		label: 'Dental or medical clinic',
		people: 'patients',
		role: 'receptionist',
		booking: { noun: 'appointment', verb: 'book an appointment', minutes: 30, party: false },
		leadNoun: 'message for the team',
		starters: ['Do you take new patients?', 'How much is a check-up?', 'Can I book for next week?', 'What are your opening hours?'],
		safety: 'You are not a clinician. Never diagnose or give medical advice. For urgent pain or swelling offer the earliest appointment. If someone describes an emergency (trouble breathing or swallowing, heavy bleeding that will not stop, a serious injury), tell them to call the local emergency number or go to the nearest emergency department now.',
	},
	salon: {
		label: 'Salon, spa or beauty',
		people: 'clients',
		role: 'receptionist',
		booking: { noun: 'appointment', verb: 'book an appointment', minutes: 60, party: false },
		leadNoun: 'message for the team',
		starters: ['What treatments do you offer?', 'How much is a haircut?', 'Can I book this Saturday?', 'Where are you located?'],
	},
	fitness: {
		label: 'Gym, studio or fitness',
		people: 'members',
		role: 'front desk assistant',
		booking: { noun: 'intro session', verb: 'book a free intro session or class', minutes: 60, party: false },
		leadNoun: 'membership enquiry',
		starters: ['How much is membership?', 'Do you have a free trial?', 'What classes do you run?', 'What are your opening hours?'],
	},
	restaurant: {
		label: 'Restaurant, café or bakery',
		people: 'guests',
		role: 'host',
		booking: { noun: 'table', verb: 'reserve a table', minutes: 90, party: true },
		leadNoun: 'catering or order enquiry',
		starters: ['What vegetarian options do you have?', 'Can I book a table for 4 on Friday?', 'Do you do takeaway?', 'What time do you close today?'],
		safety: 'For allergies, share what the menu says but always tell the guest to confirm with staff, because recipes can change.',
	},
	realestate: {
		label: 'Real estate agent',
		people: 'buyers and sellers',
		role: 'property assistant',
		booking: { noun: 'viewing or valuation', verb: 'book a viewing or a home valuation', minutes: 30, party: false },
		leadNoun: 'property enquiry',
		starters: ['What areas do you cover?', 'Can you value my home?', 'How do I book a viewing?', 'What are your fees?'],
	},
	homeservices: {
		label: 'Home services (plumbing, cleaning, repairs)',
		people: 'customers',
		role: 'office assistant',
		booking: null,
		leadNoun: 'quote request',
		starters: ['Can you fix a leaking tap?', 'Do you cover my area?', 'How much for a callout?', 'Can someone come this week?'],
		safety: 'For dangerous situations (a gas smell, sparking electrics, serious flooding) tell the customer to leave the area if needed and call the emergency service or gas emergency line first.',
	},
	retail: {
		label: 'Shop or e-commerce',
		people: 'customers',
		role: 'shop assistant',
		booking: null,
		leadNoun: 'customer enquiry',
		starters: ['Do you ship internationally?', 'What is your returns policy?', 'Do you have this in stock?', 'Where is your shop?'],
	},
	professional: {
		label: 'Law, accounting or consulting firm',
		people: 'clients',
		role: 'intake assistant',
		booking: { noun: 'consultation', verb: 'book a consultation', minutes: 30, party: false },
		leadNoun: 'new client enquiry',
		starters: ['What services do you offer?', 'How much is a first consultation?', 'Can I book a call this week?', 'Do you work with small businesses?'],
		safety: 'Never give legal, tax or financial advice. Explain what the firm offers and offer a consultation instead.',
	},
	other: {
		label: 'Other local business',
		people: 'customers',
		role: 'assistant',
		booking: { noun: 'appointment', verb: 'book an appointment', minutes: 30, party: false },
		leadNoun: 'enquiry',
		starters: ['What do you offer?', 'How much does it cost?', 'What are your opening hours?', 'How can I get in touch?'],
	},
};

export const NICHE_IDS = Object.keys(NICHES);
export const niche = (id) => NICHES[id] || NICHES.other;
