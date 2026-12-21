import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { openStore } from './db.js';
import { createBot } from './telegram.js';
import { createAccountSync } from './sepay-api.js';
import { createApp } from './web.js';

process.umask(0o077);
if (existsSync('.env')) process.loadEnvFile('.env');
let config;
try { config = loadConfig(); } catch (e) { console.error(e.message); process.exit(1); }

const store = openStore(config.dbPath);
const bot = createBot({ token: config.botToken, store, publicUrl: config.publicUrl });
const accountSync = createAccountSync({ token: config.apiToken, store });
const server = createApp({ config, store, bot, accountSync });
store.cleanup();
setInterval(() => store.cleanup(), 3600e3).unref();

server.listen(config.port, config.host, () => {
  console.log(`Website chạy tại http://${config.host}:${config.port}`);
  bot.start();
  if (config.apiToken) accountSync.start();
});
server.on('error', (e) => { console.error('Không mở được cổng:', e.message); process.exit(1); });

for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => {
  server.close();
  server.closeIdleConnections();
  await Promise.all([bot.stop(), accountSync.stop()]);
  store.close();
  process.exit(0);
});
