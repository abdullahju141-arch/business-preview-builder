import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { createGemini } from './lib/gemini.js';
import { attachRelay } from './relay.js';
import { createStore } from './store/index.js';

function makeAlert(url) {
	if (!url) return (text) => console.log('[alert]', text);
	const slack = /hooks\.slack\.com/.test(url);
	return (text) => {
		console.log('[alert]', text);
		fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(slack ? { text } : { content: text }), signal: AbortSignal.timeout(8000) }).catch((error) =>
			console.error('[alert] webhook failed:', error.message),
		);
	};
}

const store = await createStore(config);
const gemini = createGemini(config);
const alert = makeAlert(config.alertWebhookUrl);
const app = createApp({ config, store, gemini, alert });
const server = http.createServer(app.handler);
attachRelay(server, { config, store, alert, findLivePreview: app.findLivePreview });
server.listen(config.port, () => {
	console.log(`Business Preview Builder on http://localhost:${config.port} (store: ${store.kind}, AI: ${gemini.enabled ? config.textModel : 'off'})`);
	if (!config.publicUrl) console.log('Tip: set PUBLIC_URL so admin links point at your live address.');
});
