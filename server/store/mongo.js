/**
 * MongoDB store (Mongoose). Loaded only when MONGODB_URI is set.
 * Previews, their demo bookings, messages and open events expire on their own (TTL indexes).
 */

import mongoose from 'mongoose';

const ttl = { type: Date, index: { expires: 0 } };
const loose = (fields) => new mongoose.Schema({ ...fields, expiresAt: ttl }, { timestamps: true, strict: false, minimize: false });

const previewSchema = loose({
	slug: { type: String, required: true, unique: true },
	status: { type: String, enum: ['draft', 'live'], default: 'draft', index: true },
	url: String,
	niche: String,
});
const bookingSchema = loose({
	previewId: { type: String, required: true, index: true },
	reference: { type: String, required: true },
	date: { type: String, index: true },
	slotKeys: [String],
	status: { type: String, enum: ['booked', 'cancelled'], default: 'booked' },
});
// Two booked slots can never overlap, even when two visitors book at once.
bookingSchema.index({ slotKeys: 1 }, { unique: true, partialFilterExpression: { status: 'booked' } });
const messageSchema = loose({ previewId: { type: String, index: true } });
const eventSchema = loose({ previewId: { type: String, index: true }, type: String });

function plain(doc) {
	if (!doc) return null;
	const { _id, __v, ...rest } = doc;
	return { id: String(_id), ...rest };
}

function wrap(Model) {
	const isId = (id) => mongoose.isValidObjectId(id);
	return {
		async find(query = {}, { sort, limit = 0 } = {}) {
			let q = Model.find(query).lean();
			if (sort) q = q.sort(sort);
			if (limit) q = q.limit(limit);
			return (await q).map(plain);
		},
		count: (query = {}) => Model.countDocuments(query),
		async findOne(query) {
			return plain(await Model.findOne(query).lean());
		},
		async findById(id) {
			if (!isId(id)) return null;
			return plain(await Model.findById(id).lean());
		},
		async create(data) {
			return plain((await Model.create(data)).toObject());
		},
		async update(id, data) {
			if (!isId(id)) return null;
			return plain(await Model.findByIdAndUpdate(id, data, { new: true }).lean());
		},
		async remove(id) {
			if (!isId(id)) return false;
			return Boolean(await Model.findByIdAndDelete(id));
		},
		async removeMany(query) {
			return (await Model.deleteMany(query)).deletedCount;
		},
		async clear() {
			await Model.deleteMany({});
		},
	};
}

export async function createMongoStore(uri, dbName) {
	mongoose.set('strictQuery', true);
	await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000, dbName });
	console.log(`MongoDB connected (database "${dbName}")`);
	const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
	const Preview = model('Preview', previewSchema);
	const Booking = model('Booking', bookingSchema);
	const Message = model('Message', messageSchema);
	const Event = model('Event', eventSchema);
	for (const M of [Preview, Booking, Message, Event]) {
		try {
			await M.syncIndexes();
		} catch (error) {
			console.error(`[mongo] could not sync indexes for ${M.modelName}:`, error.message);
		}
	}
	return {
		kind: 'mongo',
		previews: wrap(Preview),
		bookings: wrap(Booking),
		messages: wrap(Message),
		events: wrap(Event),
		async close() {
			await mongoose.disconnect();
		},
	};
}
