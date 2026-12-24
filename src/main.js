import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { openStore } from './db.js';
import { createBots } from './bots.js';
import { createLedger } from './ledger.js';
import { createSources } from './sources.js';
import { createWebhooks } from './webhooks.js';
import { createApp } from './web.js';

process.umask(0o077);
if (existsSync('.env')) process.loadEnvFile('.env');
let config;
try { config = loadConfig(); } catch (e) { console.error(e.message); process.exit(1); }

const store = openStore(config.dbPath, config);
const ledger = createLedger({ store, urls: config.ledgerUrls, secret: config.ledgerSecret });
const bots = createBots({ store, publicUrl: config.publicUrl, ledger });
const sources = createSources({ store });
const webhooks = createWebhooks({ store });
const server = createApp({ config, store, bots, sources, webhooks });
store.cleanup();
setInterval(() => store.cleanup(), 3600e3).unref();

server.listen(config.port, config.host, () => {
  console.log(`Website chạy tại http://${config.host}:${config.port}`);
  bots.start();
  ledger.start();
  sources.start();
  webhooks.start();
});
server.on('error', (e) => { console.error('Không mở được cổng:', e.message); process.exit(1); });

for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => {
  server.close();
  server.closeIdleConnections();
  await Promise.all([bots.stop(), sources.stop(), webhooks.stop()]);
  await ledger.stop();
  store.close();
  process.exit(0);
});
