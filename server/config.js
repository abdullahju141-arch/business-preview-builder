/**
 * Settings from environment variables (and a local .env file if present).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

const env = process.env;
const production = env.NODE_ENV === 'production';
const int = (value, fallback) => {
	const n = Number.parseInt(value, 10);
	return Number.isFinite(n) && n > 0 ? n : fallback;
};
const text = (value, fallback = '') => String(value ?? fallback).trim();

if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production.');
if (production && (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD === 'change-me-please')) {
	throw new Error('ADMIN_PASSWORD must be set to your own password in production.');
}

export const config = {
	root,
	production,
	port: int(env.PORT, 3000),
	publicUrl: text(env.PUBLIC_URL).replace(/\/+$/, ''),
	mongoUri: text(env.MONGODB_URI),
	mongoDb: text(env.MONGODB_DB, 'previewbuilder'),
	geminiApiKey: text(env.GEMINI_API_KEY),
	textModel: text(env.GEMINI_TEXT_MODEL, 'gemini-3.5-flash-lite'),
	liveModel: text(env.GEMINI_LIVE_MODEL, 'gemini-3.8-live'),
	voice: text(env.GEMINI_VOICE, 'Kore'),
	liveUrl: env.GEMINI_LIVE_URL || 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
	adminPassword: env.ADMIN_PASSWORD || 'admin-pass-123',
	jwtSecret: env.JWT_SECRET || crypto.randomBytes(32).toString('hex'),
	owner: {
		name: text(env.OWNER_NAME, 'Muhammad Abdullah'),
		email: text(env.OWNER_EMAIL),
		linkedin: text(env.OWNER_LINKEDIN, 'https://www.linkedin.com/in/abdullah-samysai'),
		fiverr: text(env.OWNER_FIVERR, 'https://www.fiverr.com/abdullahju12'),
	},
	alertWebhookUrl: text(env.ALERT_WEBHOOK_URL),
	previewDays: int(env.PREVIEW_DAYS, 14),
	maxPages: int(env.MAX_PAGES, 15),
	maxCallSeconds: int(env.MAX_CALL_SECONDS, 240),
	callsPerIpPerHour: int(env.CALLS_PER_IP_PER_HOUR, 6),
	dailyCallLimit: int(env.DAILY_CALL_LIMIT, 100),
	chatPerIpPerHour: int(env.CHAT_PER_IP_PER_HOUR, 60),
	dailyChatLimit: int(env.DAILY_CHAT_LIMIT, 1500),
};
