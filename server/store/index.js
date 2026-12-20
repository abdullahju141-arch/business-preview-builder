import { createMemoryStore } from './memory.js';

export async function createStore(config) {
	if (config.mongoUri) {
		const { createMongoStore } = await import('./mongo.js');
		return createMongoStore(config.mongoUri, config.mongoDb);
	}
	return createMemoryStore();
}
