import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chatKey, openStore } from '../src/db.js';
import { createBots } from '../src/bots.js';
import { createLedger } from '../src/ledger.js';
import { checkAuth, parsePayload } from '../src/sepay.js';
import { createSources } from '../src/sources.js';
import { createWebhooks } from '../src/webhooks.js';
import { createApp } from '../src/web.js';
import { loadConfig } from '../src/config.js';
import { PRESETS, renderTemplate, templateError, testLabel } from '../src/template.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const K = (id, bot = 1) => chatKey(bot, id);
const quiet = { log() {}, error() {} };
const SECRET = 'bi-mat';
const payload = (o = {}) => ({
  id: 92704, gateway: 'Vietcombank', transactionDate: '2024-07-02 11:08:33', accountNumber: '1017588888', subAccount: '', code: null,
  content: 'NGUYEN VAN A <b>chuyển</b> tien', transferType: 'in', description: '', transferAmount: 5000000, accumulated: 105000000, referenceCode: 'FT1', ...o,
});

async function setup(t, over = {}, ledgerUrls = []) {
  const sent = [], replies = [], api = { status: 200, list: [] };
  const tg = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (req.url === '/list') {
      res.statusCode = req.headers.authorization === 'Bearer TOK' ? api.status : 401;
      return res.end(JSON.stringify({ bankaccounts: api.list }));
    }
    const via = req.url.split('/')[1].slice(3);
    if (req.url.endsWith('/getMe')) {
      if (via.endsWith('SAI')) return res.end('{"ok":false,"error_code":401,"description":"Unauthorized"}');
      return res.end(JSON.stringify({ ok: true, result: { username: 'bot_' + via.split(':')[0] } }));
    }
    if (req.url.endsWith('/getWebhookInfo')) return res.end(JSON.stringify({ ok: true, result: { url: via.endsWith('HOOK') ? 'https://khac.test' : '' } }));
    if (req.url.endsWith('/getUpdates')) await new Promise((ok) => { setTimeout(ok, 30); });
    if (req.url.endsWith('/getChat')) {
      const id = String(JSON.parse(b).chat_id);
      return res.end(JSON.stringify(id.startsWith('-100') ? { ok: true, result: { id: Number(id), type: 'supergroup', title: 'Nhóm ' + id } } : { ok: false, error_code: 400, description: 'chat not found' }));
    }
    if (!req.url.endsWith('/sendMessage')) return res.end('{"ok":true,"result":[]}');
    const r = replies.shift();
    if (!r) sent.push({ ...JSON.parse(b), via });
    const result = { message_id: 500 + sent.length, chat: { id: JSON.parse(b).chat_id }, from: { id: 9, is_bot: true, first_name: 'Tiền về' } };
    res.end(JSON.stringify(r || { ok: true, result }));
  }).listen(0, '127.0.0.1');
  await once(tg, 'listening');
  const store = openStore(':memory:', { botToken: '1:T', webhookSecret: SECRET, apiToken: 'TOK', ...over });
  const ledger = createLedger({ store, urls: ledgerUrls, secret: 'S'.repeat(32), log: quiet });
  const bots = createBots({ store, ledger, tokenPattern: /^\d+:\w+$/, apiBase: `http://127.0.0.1:${tg.address().port}`, log: quiet });
  const bot = bots.get(1);
  const config = { publicUrl: 'https://x.test', host: '127.0.0.1', port: 1, adminPassword: 'mat-khau-rat-dai', maxSkew: 300 };
  const sources = createSources({ store, url: `http://127.0.0.1:${tg.address().port}/list`, log: quiet });
  const webhooks = createWebhooks({ store, log: quiet });
  const app = createApp({ config, store, bots, sources, webhooks, log: quiet }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  t.after(async () => { await bots.stop(); await ledger.stop(); await webhooks.stop(); app.close(); app.closeAllConnections(); tg.close(); tg.closeAllConnections(); store.close(); });
  const chat = (id, o = {}) => {
    store.registerChat(1, id, 'Chat ' + id, 'group');
    store.updateChat(K(id), { approved: true, direction: 'both', accounts: '', keyword: '', min_amount: 0, show_balance: true, ...o });
  };
  const hook = async (body, { ts = Math.floor(Date.now() / 1000), sig, headers, path = '/webhook/sepay', secret = SECRET } = {}) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    sig ??= 'sha256=' + createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    const r = await fetch(base + path, { method: 'POST', body: raw, headers: headers || { 'content-type': 'application/json', 'x-sepay-timestamp': String(ts), 'x-sepay-signature': sig } });
    await bots.drain();
    return { status: r.status, body: await r.json() };
  };
  const form = (path, data, cookie = '', origin = config.publicUrl) => fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(data), headers: { cookie, origin } });
  const login = async () => (await form('/login', { password: config.adminPassword })).headers.get('set-cookie').split(';')[0];
  return { webhooks, api, ledger, sources, store, bots, bot, sent, replies, base, chat, hook, form, login };
}

test('webhook hợp lệ: lưu, báo tin, bỏ qua bản trùng', async (t) => {
  const s = await setup(t); s.chat('1');
  assert.deepEqual(await s.hook(payload()), { status: 200, body: { success: true } });
  assert.deepEqual(await s.hook(payload()), { status: 200, body: { success: true } });
  assert.equal(s.sent.length, 1);
  assert.match(s.sent[0].text, /\+5\.000\.000 đ/);
  assert.match(s.sent[0].text, /105\.000\.000 đ/);
  assert.match(s.sent[0].text, /&lt;b&gt;chuyển/);
});

test('webhook sai chữ ký, quá hạn, thiếu header, body hỏng đều bị từ chối', async (t) => {
  const s = await setup(t); s.chat('1');
  assert.equal((await s.hook(payload(), { sig: 'sha256=00' })).status, 401);
  assert.equal((await s.hook(payload(), { ts: Math.floor(Date.now() / 1000) - 301 })).status, 401);
  assert.equal((await s.hook(payload(), { headers: {} })).status, 401);
  assert.equal((await s.hook('{hỏng')).status, 400);
  assert.equal((await s.hook(payload({ transferType: 'x' }))).status, 400);
  assert.equal(s.store.summary().count, 0);
  assert.equal(s.sent.length, 0);
});

test('xác thực API Key', async (t) => {
  const s = await setup(t, { webhookSecret: '', apiKey: 'K' });
  assert.equal((await s.hook(payload(), { headers: { authorization: 'Apikey K' } })).status, 200);
  assert.equal((await s.hook(payload(), { headers: { authorization: 'Bearer K' } })).status, 401);
});

test('gửi thử (id 0) báo tin mọi lần nhưng không lưu', async (t) => {
  const s = await setup(t); s.chat('1');
  await s.hook(payload({ id: 0 })); await s.hook(payload({ id: 0 }));
  assert.equal(s.sent.length, 2);
  assert.equal(s.store.summary().count, 0);
});

test('bộ lọc từng chat', async (t) => {
  const s = await setup(t);
  s.chat('out', { direction: 'out' }); s.chat('min', { min_amount: 6000000 }); s.chat('acc', { accounts: '999, 1017588888' });
  s.chat('kw', { keyword: 'nguyen van' }); s.chat('hide', { show_balance: false }); s.chat('off', { approved: false });
  await s.hook(payload());
  assert.deepEqual(s.sent.map((m) => m.chat_id).sort(), ['acc', 'hide', 'kw']);
  assert.doesNotMatch(s.sent.find((m) => m.chat_id === 'hide').text, /Số dư/);
});

test('hàng đợi: lỗi tạm thời thử lại, 403 dừng, nâng cấp nhóm đổi id', async (t) => {
  const s = await setup(t); s.chat('1');
  s.replies.push({ ok: false, error_code: 500, description: 'lỗi' });
  await s.hook(payload());
  assert.equal(s.store.outboxProblems()[0].status, 'pending');
  s.store.db.exec('UPDATE outbox SET next_at=0');
  await s.bot.drain();
  assert.equal(s.sent.length, 1);
  s.replies.push({ ok: false, error_code: 403, description: 'blocked' });
  await s.hook(payload({ id: 2 }));
  assert.equal(s.store.outboxProblems()[0].status, 'failed');
  s.replies.push({ ok: false, error_code: 400, description: 'upgraded', parameters: { migrate_to_chat_id: -1005 } });
  await s.hook(payload({ id: 3 }));
  assert.equal(s.sent.at(-1).chat_id, '-1005');
  assert.equal(s.store.chat(K('1')), undefined);
  s.replies.push({ ok: false, error_code: 429, description: 'chậm lại', parameters: { retry_after: 60 } });
  await s.hook(payload({ id: 4 }));
  assert.equal(s.store.due(1, Date.now()).length, 1);
});

test('lệnh bot: chat lạ không xem được số dư, chat đã duyệt chỉ thấy phần của mình', async (t) => {
  const s = await setup(t);
  await s.hook(payload()); await s.hook(payload({ id: 2, accountNumber: '222', accumulated: 0 }));
  const say = async (id, text) => { const n = s.sent.length; await s.bot.handleUpdate({ message: { text, chat: { id, type: 'private', first_name: 'A' } } }); return s.sent[n]?.text; };
  assert.equal(await say(7, '/sodu'), undefined);
  assert.equal(s.store.chat(K(7)), undefined);
  assert.match(await say(7, '/start'), /cần duyệt/);
  assert.equal(await say(7, '/gd'), undefined);
  s.chat(7, { accounts: '1017588888' });
  assert.match(await say(7, '/sodu'), /105\.000\.000/);
  assert.doesNotMatch(await say(7, '/sodu'), /222/);
  assert.match(await say(7, '/homnay'), /0 GD/);
  s.chat(7, { show_balance: false });
  assert.doesNotMatch(await say(7, '/sodu'), /105/);
  await s.bot.handleUpdate({ my_chat_member: { chat: { id: 7, type: 'private' }, new_chat_member: { status: 'kicked' } } });
  assert.equal(s.store.chat(K(7)).approved, 0);
});

test('website: đăng nhập, CSRF, khóa sau nhiều lần sai, chống XSS và công thức CSV', async (t) => {
  const s = await setup(t);
  await s.hook(payload({ content: '=1+1<script>' }));
  const get = (p, cookie = '') => fetch(s.base + p, { headers: { cookie }, redirect: 'manual' });
  for (const p of ['/', '/chats', '/status', '/export.csv']) assert.equal((await get(p)).headers.get('location'), '/login');
  const c = await s.login();
  const home = await (await get('/', c)).text();
  assert.match(home, /=1\+1&lt;script&gt;/);
  assert.doesNotMatch(home, /<script>/);
  assert.match(await (await get('/export.csv', c)).text(), /"'=1\+1<script>"/);
  assert.match(await (await get('/?type=out&q=%25', c)).text(), /Không có giao dịch khớp/);
  s.store.registerChat(1, '5', 'Nhóm', 'group');
  assert.equal((await s.form('/chats', { id: K('5'), action: 'save', approved: 'on' }, c, 'https://evil.test')).status, 403);
  assert.equal(s.store.chat(K('5')).approved, 0);
  assert.equal((await s.form('/chats', { id: K('5'), action: 'save', approved: 'on', min_amount: '10.000' }, c)).status, 303);
  assert.equal(s.store.chat(K('5')).min_amount, 10000);
  for (const p of ['/chats', '/status']) assert.equal((await get(p, c)).status, 200);
  await s.form('/logout', {}, c);
  assert.equal((await get('/', c)).status, 303);
  for (let i = 0; i < 10; i++) assert.equal((await s.form('/login', { password: 'sai' })).status, 401);
  assert.equal((await s.form('/login', { password: 'mat-khau-rat-dai' })).status, 429);
});

test('số dư lấy theo thời gian giao dịch dù webhook đến sai thứ tự', async (t) => {
  const s = await setup(t);
  await s.hook(payload({ id: 11, transactionDate: '2024-07-02 12:00:00', accumulated: 200 }));
  await s.hook(payload({ id: 10, transactionDate: '2024-07-02 11:00:00', accumulated: 100 }));
  assert.equal(s.store.accounts()[0].known.balance, 200);
});

test('cấu hình thiếu bị chặn', () => assert.throws(() => loadConfig({}), /ADMIN_PASSWORD/));

const TX = { id: 5, gateway: 'ACB', date: '2024-07-02 11:08:33', account: '123', sub_account: '', code: '', content: 'A <b> & B', type: 'out', description: '', amount: 20735000, balance: 900000, reference: 'R1' };

test('mẫu tin: thay biến, ẩn dòng trống, chặn thẻ và biến sai', () => {
  const opt = { showBalance: true, accountName: 'NGUYEN A' };
  assert.equal(renderTemplate('Tiền {{vao_hay_ra}} <code>{{cong_hay_tru}}{{ amount }} đ</code>\nMã: {{code}}\n{{account_name}}\n{{transaction_content}}', TX, opt),
    'Tiền ra <code>-20.735.000 đ</code>\nNGUYEN A\nA &lt;b&gt; &amp; B');
  assert.equal(renderTemplate('SD {{accumulated}}\nx', TX, { showBalance: false }), 'x');
  assert.equal(renderTemplate('SD {{accumulated}}', TX, { showBalance: false }), null);
  assert.equal(renderTemplate('<script>1 < 2 & 3</script> <a href="https://x.vn/?a=1">x</a>', TX, opt), '&lt;script&gt;1 &lt; 2 &amp; 3&lt;/script&gt; <a href="https://x.vn/?a=1">x</a>');
  assert.equal(renderTemplate('<b>{{code}}\n{{amount}}</b>', TX, opt), '<b>\n20.735.000</b>');
  assert.match(templateError('<b>x'), /chưa được đóng/);
  assert.match(templateError('<b><i>x</b></i>'), /sai chỗ/);
  assert.match(templateError('{{constructor}}'), /Không có biến/);
  assert.match(templateError(' '), /trống/);
  for (const [n, t] of PRESETS) assert.equal(templateError(t), null, n);
  const zh = PRESETS.find(([n]) => n.startsWith('中文'))[1];
  const giao = { id: 1, type: 'in', amount: 50000, balance: 0, account: '1', gateway: 'ACB', sub_account: '', date: '2026-12-23 08:00:00', content: 'x', description: '', code: '', reference: '' };
  assert.match(renderTemplate(zh, giao, { showBalance: true }), /收入: <code>\+50\.000 VND/);
  assert.match(renderTemplate(zh, { ...giao, type: 'out' }, { showBalance: true }), /支出: <code>-50\.000 VND/);
  assert.doesNotMatch(renderTemplate(zh, giao, { showBalance: true }), /余额|户名|参考号/);
});

test('chat: đổi tên, đổi ID, chọn tài khoản, mẫu riêng và gửi thử', async (t) => {
  const s = await setup(t); s.chat('-1001');
  s.store.saveAccount('1017588888', 'NGUYEN VAN A', 'VCB');
  const c = await s.login();
  const save = (o) => s.form('/chats', { id: K('-1001'), new_id: '-1001', action: 'save', approved: 'on', scope: 'all', mode: 'default', ...o }, c);
  // Chọn "một số tài khoản" mà không chọn gì thì không được thành "tất cả".
  assert.equal((await save({ scope: 'some' })).status, 400);
  const loi = await (await save({ mode: 'custom', template: '<b>x' })).text();
  assert.equal(loi.match(/<details class="card fold" open>/g).length, 1); // lỗi thì chat đó tự mở, chat khác vẫn thu gọn
  assert.match(loi, /<code>-1001<\/code> · /);
  assert.equal((await save({ mode: 'custom', template: '<b>x' })).status, 400);
  assert.equal((await save({ new_id: '-55' })).status, 400);
  assert.equal(s.store.chat(K('-1001')).name, '');
  // Gửi tin mẫu không được thì không lưu; gửi được thì lưu luôn, và nhắc nếu chưa bật nhận thông báo.
  assert.equal((await save({ action: 'test', new_id: '-55', mode: 'custom', template: 'MAU' })).status, 400);
  assert.equal(s.store.chat(K('-1001')).template, '');
  const tested = await save({ action: 'test', mode: 'custom', template: 'MAU {{account_name}}' });
  assert.equal(tested.status, 200);
  const ok = await tested.text();
  assert.match(ok, /đã lưu cài đặt/); assert.doesNotMatch(ok, /CHƯA bật/);
  assert.equal(s.sent.at(-1).chat_id, '-1001');
  assert.match(s.sent.at(-1).text, /Tin thử<\/b>\nMAU NGUYEN VAN A/);
  assert.equal(s.store.chat(K('-1001')).template, 'MAU {{account_name}}');
  const off = await s.form('/chats', { id: K('-1001'), new_id: '-1001', action: 'test', scope: 'all', mode: 'custom', template: '收入 {{amount}} đ' }, c);
  assert.match(await off.text(), /CHƯA bật/);
  assert.match(s.sent.at(-1).text, /^🧪 <b>测试消息<\/b>\n收入/);
  assert.equal(s.store.chat(K('-1001')).approved, 0);
  assert.deepEqual(PRESETS.map(([, x]) => testLabel(x)), ['Tin thử', 'Tin thử', 'Tin thử', '测试消息', 'Tin thử / 测试消息']);
  s.store.enqueue(K('-1001'), 'cũ');
  assert.equal((await save({ new_id: '-1002', name: 'Kế toán', scope: 'some', account: '1017588888', mode: 'custom', template: '{{account_name}} {{amount}}' })).status, 303);
  assert.equal(s.store.chat(K('-1001')), undefined);
  assert.equal(s.store.chat(K('-1002')).name, 'Kế toán');
  s.sent.length = 0;
  await s.hook(payload()); await s.hook(payload({ id: 2, accountNumber: '999' }));
  assert.deepEqual(s.sent.map((m) => [m.chat_id, m.text]), [['-1002', 'NGUYEN VAN A 5.000.000']]);
  s.store.registerChat(1, '-1002', 'Tên Telegram mới', 'supergroup');
  assert.equal(s.store.chat(K('-1002')).name, 'Kế toán');
  s.chat('-1003');
  assert.equal((await s.form('/chats', { id: K('-1003'), new_id: '-1002', action: 'save' }, c)).status, 400);
  assert.equal((await s.form('/chats', { new_id: '-1004', bot_id: '1', action: 'add' }, c)).status, 303);
  assert.equal(s.store.chat(K('-1004')).approved, 0);
  assert.equal((await s.form('/chats', { new_id: '44', bot_id: '1', action: 'add' }, c)).status, 400);
});

test('xem trước và trang tài khoản không cho chèn mã', async (t) => {
  const s = await setup(t); const c = await s.login();
  assert.equal((await s.form('/preview', { mode: 'default' })).headers.get('location'), '/login');
  const p = async (o) => (await s.form('/preview', o, c)).json();
  assert.match((await p({ mode: 'custom', template: '<img src=x onerror=1>{{amount}}' })).html, /^&lt;img/);
  assert.match((await p({ mode: 'custom', template: '{{sai}}' })).error, /sai/);
  assert.equal((await s.form('/accounts', { number: '777', name: '<script>', bank: 'MB', action: 'save' }, c)).status, 303);
  assert.equal((await s.form('/accounts', { number: '7 7', action: 'save' }, c)).status, 400);
  const get = async (path) => (await fetch(s.base + path, { headers: { cookie: c } })).text();
  s.chat('1');
  for (const path of ['/accounts', '/chats']) assert.match(await get(path), /&lt;script&gt;/);
  assert.doesNotMatch(await get('/accounts'), /<script>/);
});

test('ghi nhớ đăng nhập: cookie 400 ngày và tự gia hạn', async (t) => {
  const s = await setup(t);
  const r = await s.form('/login', { password: 'mat-khau-rat-dai', remember: 'on' });
  assert.match(r.headers.get('set-cookie'), /Max-Age=34560000/);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const open = () => fetch(s.base + '/', { headers: { cookie }, redirect: 'manual' });
  assert.equal((await open()).headers.get('set-cookie'), null);
  s.store.db.prepare('UPDATE sessions SET expires_at=?').run(Date.now() + 86400e3);
  assert.match((await open()).headers.get('set-cookie'), /Max-Age=34560000/);
  assert.ok(s.store.db.prepare('SELECT expires_at e FROM sessions').get().e > Date.now() + 399 * 86400e3);
  assert.match((await s.form('/logout', {}, cookie)).headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await open()).status, 303);
});

test('nâng cấp cơ sở dữ liệu của phiên bản đầu, giữ nguyên dữ liệu', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sodu-')); t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'a.db'), old = new DatabaseSync(path);
  old.exec(`CREATE TABLE chats (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, direction TEXT NOT NULL DEFAULT 'both',
    accounts TEXT NOT NULL DEFAULT '', keyword TEXT NOT NULL DEFAULT '', min_amount INTEGER NOT NULL DEFAULT 0, show_balance INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    INSERT INTO chats (id,title,kind,approved,created_at) VALUES ('1','A','private',1,1); INSERT INTO sessions VALUES ('t', 9999999999999);
    CREATE TABLE outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE, text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, gateway TEXT NOT NULL, date TEXT NOT NULL, account TEXT NOT NULL, sub_account TEXT NOT NULL,
    code TEXT NOT NULL, content TEXT NOT NULL, type TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER NOT NULL, balance INTEGER NOT NULL, reference TEXT NOT NULL,
    raw TEXT NOT NULL, received_at INTEGER NOT NULL); CREATE INDEX tx_date ON transactions(date DESC, id DESC); CREATE INDEX tx_account ON transactions(account, date DESC, id DESC);
    INSERT INTO transactions VALUES (7,'ACB','2024-01-01 00:00:00','1','','','cu','in','',5,0,'','',1);
    INSERT INTO outbox (chat_id,text,next_at,created_at) VALUES ('1','chờ',0,0);`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const s = openStore(path, { botToken: '9:ENV', webhookSecret: 'ENV' });
    assert.equal(s.approvedChats()[0].id, '1:1');
    assert.equal(s.due(1, Date.now())[0].target, '1');
    assert.equal(s.bots().length, 1);
    assert.deepEqual(s.sources().map((x) => [x.path, x.webhook_secret]), [['', 'ENV']]);
    assert.deepEqual(s.transactions().map((x) => [x.id, x.source_id, x.content, x.seq]), [[7, 1, 'cu', 1]]);
    assert.equal(s.approvedChats()[0].template, '');
    assert.equal(s.session('t').remember, 0);
    s.close();
  }
});

test('đồng bộ tài khoản từ SePay: tên chủ, tên tự đặt được ưu tiên, lỗi không làm mất dữ liệu', async (t) => {
  const s = await setup(t); s.chat('1'); const c = await s.login();
  const page = async (p) => (await fetch(s.base + p, { headers: { cookie: c } })).text();
  s.api.list = [{ account_number: '1017588888', account_holder_name: 'TRAN <A>', accumulated: '2625076186.00', last_transaction: '2024-07-02 11:08:33', label: '', active: '1', bank_short_name: 'ACB', bank_full_name: 'NH A Chau' }];
  assert.equal((await s.form('/accounts', { action: 'sync' }, c)).headers.get('location'), '/accounts?done=sync');
  await s.hook(payload({ accumulated: 0 }));
  assert.match(s.sent[0].text, /TRAN &lt;A&gt;/);
  for (const p of ['/', '/accounts', '/chats']) assert.match(await page(p), /TRAN &lt;A&gt;/);
  assert.match(await page('/'), /2\.625\.076\.186 đ/);
  assert.match(await page('/accounts'), /Đang hoạt động/);
  // Lưu tên trống giữ tên từ SePay; tên tự đặt được ưu tiên và không mất khi đồng bộ lại.
  await s.form('/accounts', { number: '1017588888', name: '', action: 'save' }, c);
  assert.equal(s.store.accountName('1017588888'), 'TRAN <A>');
  await s.form('/accounts', { number: '1017588888', name: 'Shop', action: 'save' }, c);
  await s.sources.syncAll();
  assert.equal(s.store.accountName('1017588888'), 'Shop');
  s.api.status = 500; await s.sources.syncAll();
  assert.match(s.sources.syncState().error, /HTTP 500/);
  assert.equal(s.store.accountDirectory()[0].linked, 1);
});

test('thiếu hoặc sai API Token', async (t) => {
  const s = await setup(t, { apiToken: '' }); const c = await s.login();
  assert.match(await (await fetch(s.base + '/accounts', { headers: { cookie: c } })).text(), /cần một API Token/);
  const bad = await setup(t, { apiToken: 'SAI' });
  await bad.sources.syncAll();
  assert.match(bad.sources.syncState().error, /từ chối API Token/);
});

test('nhiều bot: thêm, chọn bot theo chat, đổi token, xóa', async (t) => {
  const s = await setup(t); const c = await s.login();
  const post = (o) => s.form('/bots', o, c);
  assert.equal((await post({ action: 'add', token: '2:BBBB' })).status, 303);
  for (const [token, why] of [['xx', /không đúng dạng/], ['2:KHAC', /đã có/], ['3:SAI', /không nhận token/], ['3:HOOK', /webhook/]]) {
    const r = await post({ action: 'add', token });
    assert.equal(r.status, 400);
    const body = await r.text();
    assert.match(body, why);
    assert.doesNotMatch(body, /3:SAI|3:HOOK/);
  }
  const page = async (p) => (await fetch(s.base + p, { headers: { cookie: c } })).text();
  assert.match(await page('/bots'), /@bot_2/);
  assert.doesNotMatch(await page('/bots'), /2:BBBB/);
  // Cùng một người nhắn hai bot là hai chat độc lập.
  for (const id of [1, 2]) await s.bots.get(id).handleUpdate({ message: { text: '/start', chat: { id: 7, type: 'private', first_name: 'A' } } });
  assert.equal(s.store.chats().length, 2);
  s.chat('-1001');
  s.store.updateChat(K(7, 2), { ...s.store.chat(K(7, 2)), approved: true });
  s.sent.length = 0;
  await s.hook(payload());
  assert.deepEqual(s.sent.map((m) => [m.via, m.chat_id]).sort(), [['1:T', '-1001'], ['2:BBBB', '7']]);
  // Chuyển nhóm sang bot thứ hai.
  assert.equal((await s.form('/chats', { id: K('-1001'), new_id: '-1001', bot_id: '2', action: 'save', approved: 'on' }, c)).status, 303);
  assert.equal(s.store.chat(K('-1001')), undefined);
  assert.equal((await post({ action: 'replace', id: '2', token: '5:MOI' })).status, 303);
  s.sent.length = 0;
  await s.hook(payload({ id: 2 }));
  assert.deepEqual(s.sent.map((m) => m.via), ['5:MOI', '5:MOI']);
  assert.equal((await post({ action: 'replace', id: '99', token: '6:X' })).status, 400);
  assert.equal((await post({ action: 'delete', id: '2' })).status, 303);
  assert.equal(s.store.chats().length, 1);
  assert.equal(s.bots.get(2), undefined);
  await post({ action: 'delete', id: '1' });
  for (const p of ['/bots', '/chats', '/status']) assert.match(await page(p), /Chưa có bot/);
  assert.equal((await s.hook(payload({ id: 3 }))).status, 200);
});

test('bot thêm khi đang chạy bắt đầu nhận tin ngay và dừng gọn', async (t) => {
  const s = await setup(t);
  s.bots.start();
  await s.bots.add('2:BBBB');
  for (let i = 0; i < 50 && !s.bots.list().every((b) => b.connected); i++) await new Promise((ok) => { setTimeout(ok, 20); });
  assert.deepEqual(s.bots.list().map((b) => [b.username, b.connected, b.token]), [['bot_1', true, undefined], ['bot_2', true, undefined]]);
  await s.bots.replace(1, '1:MOI');
  assert.equal(s.store.bot(1).token, '1:MOI');
});

test('nhiều tài khoản SePay: URL, khóa, API Token riêng', async (t) => {
  const s = await setup(t); s.chat('1'); const c = await s.login();
  const post = (o) => s.form('/sepay', o, c);
  const page = async (p) => (await fetch(s.base + p, { headers: { cookie: c } })).text();
  assert.equal((await post({ action: 'add', name: 'Cty B', auth: 'hmac' })).status, 303);
  const b = s.store.sources()[1], path = '/webhook/sepay/' + b.path;
  assert.equal((await s.hook(payload(), { path, secret: '' })).status, 401); // chưa có khóa thì từ chối, kể cả chữ ký bằng khóa rỗng
  assert.equal((await post({ action: 'save', id: b.id, name: 'Cty B', auth: 'hmac', secret: 'KHOA-B' })).status, 303);
  assert.equal((await s.hook(payload(), { path })).status, 401); // khóa của tài khoản khác
  assert.equal((await s.hook(payload(), { secret: 'KHOA-B' })).status, 401);
  assert.equal((await s.hook(payload(), { path, secret: 'KHOA-B' })).status, 200);
  assert.equal((await s.hook(payload(), { path, secret: 'KHOA-B' })).status, 200);
  assert.equal((await s.hook(payload())).status, 200);
  assert.equal(s.sent.length, 2); // cùng id nhưng khác tài khoản SePay không bị coi là trùng
  assert.equal((await s.hook(payload(), { path: '/webhook/sepay/' + 'a'.repeat(24) })).status, 404);
  // Lưu mà để trống khóa thì giữ khóa cũ; đổi kiểu xác thực phải nhập khóa.
  await post({ action: 'save', id: b.id, name: 'Đổi tên', auth: 'hmac' });
  assert.equal(s.store.source(b.id).webhook_secret, 'KHOA-B');
  assert.equal((await post({ action: 'save', id: b.id, name: 'x', auth: 'apikey' })).status, 400);
  assert.equal((await post({ action: 'save', id: b.id, name: 'Đổi tên', auth: 'apikey', secret: 'AK' })).status, 303);
  assert.equal((await s.hook(payload({ id: 9 }), { path, headers: { authorization: 'Apikey AK' } })).status, 200);
  // Danh sách tài khoản của mỗi nguồn độc lập.
  const acc = (n) => [{ account_number: n, account_holder_name: 'CHU ' + n, accumulated: '0', active: '1' }];
  s.api.list = acc('111'); await s.sources.syncAll();
  s.api.list = acc('222');
  await post({ action: 'save', id: b.id, name: 'Đổi tên', auth: 'apikey', api_token: 'TOK' });
  assert.deepEqual(s.store.accountDirectory().filter((a) => a.linked).map((a) => [a.number, a.source]), [['111', 'SePay chính'], ['222', 'Đổi tên']]);
  for (const p of ['/sepay', '/accounts', '/status']) {
    const body = await page(p);
    assert.match(body, /Đổi tên/);
    assert.doesNotMatch(body, /KHOA-B|>AK<|"AK"|"TOK"|bi-mat/);
  }
  await post({ action: 'save', id: b.id, name: 'Đổi tên', auth: 'apikey', drop_token: 'on' });
  assert.equal(s.store.accountDirectory().some((a) => a.number === '222' && a.linked), false);
  const count = s.store.summary().count;
  assert.equal((await post({ action: 'delete', id: b.id })).status, 303);
  assert.equal((await s.hook(payload({ id: 10 }), { path, headers: { authorization: 'Apikey AK' } })).status, 404);
  assert.equal(s.store.summary().count, count);
  assert.equal((await fetch(s.base + '/sepay', { redirect: 'manual' })).headers.get('location'), '/login');
});

test('báo thẳng sang bot kế toán: chỉ giao dịch thật, gửi lại khi lỗi', async (t) => {
  const got = []; let status = 200;
  const ledger = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (status === 200) got.push({ auth: req.headers.authorization, ...JSON.parse(b) });
    res.statusCode = status; res.end('{"result":"booked"}');
  }).listen(0, '127.0.0.1');
  await once(ledger, 'listening');
  t.after(() => { ledger.close(); ledger.closeAllConnections(); });
  const s = await setup(t, {}, [`http://127.0.0.1:${ledger.address().port}/notice`]);
  s.chat('-1001'); s.chat('-1002', { direction: 'out' });
  await s.hook(payload({ id: 0 }));
  await s.ledger.drain();
  assert.deepEqual(got.map((g) => [g.chat_id, g.test, g.ref]), [['-1001', true, 'test'], ['-1002', true, 'test']]);
  got.length = 0;
  await s.form('/chats', { id: K('-1001'), new_id: '-1001', approved: '1', action: 'test', direction: 'both', scope: 'all', mode: 'default' }, await s.login());
  await s.ledger.drain();
  assert.deepEqual(got.map((g) => [g.chat_id, g.message_id, g.test, g.ref, g.amount]), [['-1001', 503, true, 'test', 20735000]]);
  got.length = 0;
  await s.hook(payload()); await s.hook(payload());
  await s.ledger.drain();
  assert.deepEqual(got, [{
    auth: 'Bearer ' + 'S'.repeat(32), chat_id: '-1001', message_id: 504, direction: 'in', amount: 5000000, ref: '1:92704',
    from: { id: 9, is_bot: true, first_name: 'Tiền về' },
  }]);

  status = 503;
  await s.hook(payload({ id: 2, transferType: 'out', transferAmount: 700 }));
  await s.ledger.drain();
  assert.equal(got.length, 1);
  assert.equal(s.sent.length, 6, 'bot kế toán lỗi không được làm tin Telegram gửi lại');
  status = 200;
  s.store.db.exec('UPDATE ledger_jobs SET next_at=0');
  await s.ledger.drain();
  assert.deepEqual(got.slice(1).map((g) => [g.chat_id, g.direction, g.amount]), [['-1001', 'out', 700], ['-1002', 'out', 700]]);
  assert.equal(s.store.nextLedgerJob(`http://127.0.0.1:${ledger.address().port}/notice`, Date.now()), undefined);
});

test('cấu hình bot kế toán: chỉ địa chỉ trong máy và phải có khóa', () => {
  const env = { PUBLIC_URL: 'https://x.test', ADMIN_PASSWORD: 'mat-khau-rat-dai' };
  const url = 'http://127.0.0.1:3914/notice';
  assert.deepEqual(loadConfig(env).ledgerUrls, []);
  assert.deepEqual(loadConfig({ ...env, LEDGER_URLS: url, LEDGER_SECRET: 'S'.repeat(32) }).ledgerUrls, [url]);
  assert.throws(() => loadConfig({ ...env, LEDGER_URLS: url }), /LEDGER_SECRET/);
  assert.throws(() => loadConfig({ ...env, LEDGER_URLS: 'https://khac.test/notice', LEDGER_SECRET: 'S'.repeat(32) }), /LEDGER_URLS/);
});

const SECOND = { id: 5, accountNumber: '999', content: 'khac', transferType: 'out', transferAmount: 7000, accumulated: 88, referenceCode: 'FT2', description: 'SD 88' };

test('API Token: chỉ thấy tài khoản, loại giao dịch và số dư được cấp', async (t) => {
  const s = await setup(t);
  await s.hook(payload()); await s.hook(payload(SECOND)); await s.hook(payload({ id: 6, accountNumber: '777', subAccount: 'VA1' }));
  const cookie = await s.login();
  const make = async (o) => {
    const r = await s.form('/api/tokens', { action: 'add', name: 'KT', direction: 'both', scope: 'some', ...o }, cookie);
    return { status: r.status, token: /sodu_[\w-]{43}/.exec(await r.text())?.[0] };
  };
  const get = async (path, token, o = {}) => {
    const r = await fetch(s.base + '/userapi/' + path, { headers: token ? { authorization: `Bearer ${token}` } : {}, ...o });
    return { status: r.status, headers: r.headers, body: await r.json() };
  };
  // Mỗi khóa gọi tối đa 5 lần một giây, nên mỗi nhóm kiểm tra dùng khóa riêng.
  const one = (await make({ account: '999', show_balance: 'on' })).token;
  const list = await get('transactions/list', one);
  assert.deepEqual(list.body, { status: 200, error: null, messages: { success: true }, transactions: [{
    id: '2', bank_brand_name: 'Vietcombank', account_number: '999', transaction_date: '2024-07-02 11:08:33', amount_out: '7000.00', amount_in: '0.00', accumulated: '88.00',
    transaction_content: 'khac', reference_number: 'FT2', code: null, sub_account: '', bank_account_id: '999' }] });
  assert.deepEqual((await get('transactions/list?account_number=1017588888', one)).body.transactions, []);
  assert.equal((await get('transactions/details/1', one)).status, 404);
  assert.equal((await get('transactions/details/2', one)).body.transaction.id, '2');
  assert.deepEqual((await get('bankaccounts/list', one)).body.bankaccounts.map((a) => [a.account_number, a.accumulated]), [['999', '88.00']]);
  const over = await get('transactions/count', one);
  assert.equal(over.status, 429);
  assert.equal(over.headers.get('retry-after'), '1');

  const hidden = (await make({ account: '999' })).token;
  assert.equal((await get('transactions/list', hidden)).body.transactions[0].accumulated, '0.00');
  assert.equal((await get('bankaccounts/details/999', hidden)).body.bankaccount.accumulated, '0.00');
  assert.equal((await get('bankaccounts/details/1017588888', hidden)).status, 404);

  const all = (await make({ scope: 'all', direction: 'in' })).token;
  assert.deepEqual((await get('transactions/list', all)).body.transactions.map((x) => x.id), ['3', '1']);
  assert.equal((await get('transactions/count?since_id=2&transaction_date_max=2024-07-02', all)).body.count_transactions, 1);
  assert.equal((await get('transactions/list?transaction_date_min=hom-qua', all)).status, 400);
  assert.equal((await get('transactions/list', all, { method: 'POST' })).status, 405);
  const virtual = (await make({ account: 'VA1' })).token;
  assert.deepEqual((await get('transactions/list', virtual)).body.transactions.map((x) => x.id), ['3']);

  assert.equal((await make({})).status, 400); // không chọn tài khoản nào thì không được hiểu là tất cả
  assert.equal((await get('transactions/list')).status, 401);
  assert.equal((await get('transactions/list', 'sodu_sai')).body.messages.success, false);
  assert.ok(!JSON.stringify(s.store.apiTokens()).includes(one));
  assert.ok(!(await (await fetch(s.base + '/api', { headers: { cookie } })).text()).includes(one));
  await s.form('/api/tokens', { action: 'save', id: '4', name: 'KT', scope: 'some', account: '999' }, cookie);
  assert.deepEqual((await get('transactions/list', virtual)).body.transactions.map((x) => x.id), ['2']);
  await s.form('/api/tokens', { action: 'delete', id: '4' }, cookie);
  assert.equal((await get('transactions/list', virtual)).status, 401);
  assert.equal((await fetch(s.base + '/api', { redirect: 'manual' })).status, 303);
});

test('webhook gửi đi: đúng tài khoản, ký như SePay, gửi lại, tắt và thu hẹp quyền', async (t) => {
  const s = await setup(t), got = [];
  let status = 200, reply = '{"success":true}';
  const target = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    got.push({ raw, headers: req.headers, body: JSON.parse(raw) });
    res.writeHead(status, status === 302 ? { location: '/khac' } : {}).end(reply);
  }).listen(0, '127.0.0.1');
  await once(target, 'listening');
  t.after(() => { target.close(); target.closeAllConnections(); });
  const cookie = await s.login(), url = `http://127.0.0.1:${target.address().port}/nhan`;
  const save = (o) => s.form('/api/webhooks', { action: 'save', id: '1', name: 'Web', url, auth: 'hmac', active: 'on', scope: 'some', account: '999', direction: 'both', ...o }, cookie);
  const page = await (await save({ action: 'add' })).text();
  const secret = /whsec_[\w-]+/.exec(page)[0];
  await s.hook(payload()); await s.hook(payload(SECOND)); await s.hook(payload(SECOND)); await s.webhooks.drain();
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].body, { id: 2, gateway: 'Vietcombank', transactionDate: '2024-07-02 11:08:33', accountNumber: '999', subAccount: '', code: null,
    content: 'khac', transferType: 'out', description: '', transferAmount: 7000, accumulated: 0, referenceCode: 'FT2' });
  assert.equal(checkAuth(got[0].headers, Buffer.from(got[0].raw), { webhookSecret: secret, maxSkew: 300 }), null);
  assert.equal(parsePayload(Buffer.from(got[0].raw)).amount, 7000);

  for (const [code, text, reason] of [[500, '', /HTTP 500/], [200, '{"success":false}', /success: false/], [302, '', /chuyển hướng/]]) {
    status = code; reply = text;
    const id = 100 + got.length;
    await s.hook(payload({ ...SECOND, id })); await s.webhooks.drain();
    const last = s.store.deliveries()[0];
    assert.equal(last.status, 'pending');
    assert.match(last.error, reason);
    assert.ok(last.next_at > Date.now() + 50e3);
  }
  status = 200; reply = 'ok';
  const due = () => s.store.db.exec('UPDATE deliveries SET next_at=0');
  const before = got.length;
  due(); await s.webhooks.drain();
  assert.equal(got.length, before + 3);
  assert.ok(s.store.deliveries().every((d) => d.status === 'done'));

  // Giao dịch đang chờ không được gửi nếu quyền đã bị thu hẹp.
  status = 500;
  await s.hook(payload({ ...SECOND, id: 200 })); await s.webhooks.drain();
  await save({ account: '1017588888', show_balance: 'on' });
  const mark = got.length;
  due(); await s.webhooks.drain();
  assert.equal(got.length, mark);
  assert.equal(s.store.deliveries()[0].status, 'skipped');

  // Gửi thử lưu luôn cài đặt, dùng id 0.
  status = 200;
  assert.match(await (await save({ action: 'test', auth: 'apikey', secret: 'khoa-rieng-1' })).text(), /gửi thử thành công/);
  assert.equal(got.at(-1).body.id, 0);
  assert.equal(got.at(-1).headers.authorization, 'Apikey khoa-rieng-1');
  assert.equal(s.store.webhook(1).auth, 'apikey');
  s.store.updateWebhook(1, { ...s.store.webhook(1), active: 0 });
  const quietMark = got.length;
  await s.hook(payload({ id: 300 })); await s.webhooks.drain();
  assert.equal(got.length, quietMark);

  for (const bad of ['ftp://a.test', 'khong-phai-url', 'https://x.test/webhook/sepay', 'http://127.0.0.1:1/webhook/sepay', 'https://a:b@c.test']) assert.equal((await save({ url: bad })).status, 400);
  assert.equal((await save({ account: '' })).status, 400);
  assert.equal((await s.form('/api/webhooks', { action: 'add' }, cookie, 'https://ke-xau.test')).status, 403);
  await s.form('/api/webhooks', { action: 'delete', id: '1' }, cookie);
  assert.equal(s.store.deliveries().length, 0);
});

test('một webhook đứng không chặn webhook khác, hết lượt thì dừng và gửi lại bằng tay', async (t) => {
  const s = await setup(t), got = [];
  let hang = null;
  const target = createServer((req, res) => {
    got.push(req.url);
    if (req.url === '/treo') hang = res; else res.writeHead(req.url === '/hong' ? 500 : 204).end();
  }).listen(0, '127.0.0.1');
  await once(target, 'listening');
  t.after(() => { target.close(); target.closeAllConnections(); });
  for (const name of ['treo', 'nhanh', 'hong']) s.store.addWebhook({ name, url: `http://127.0.0.1:${target.address().port}/${name}`, auth: 'none', secret: '', active: 1, accounts: '', direction: 'both', show_balance: 1 });
  await s.hook(payload());
  while (!hang || !s.store.deliveries().some((d) => d.hook === 'nhanh' && d.status === 'done')) await new Promise((ok) => { setTimeout(ok, 5); });
  hang.writeHead(200).end();
  await s.webhooks.drain();
  s.store.db.exec("UPDATE deliveries SET next_at=0, attempts=12 WHERE status='pending'");
  await s.webhooks.drain();
  assert.equal(s.store.stoppedDeliveries(), 1);
  await s.form('/api/retry', {}, await s.login());
  await s.webhooks.drain();
  assert.equal(s.store.stoppedDeliveries(), 0);
  assert.equal(got.filter((u) => u === '/hong').length, 3);
});

test('sửa giao dịch trên web: giữ bản gốc, khôi phục, từ chối số liệu sai', async (t) => {
  const s = await setup(t);
  await s.hook(payload());
  assert.equal((await fetch(s.base + '/transactions', { method: 'POST', redirect: 'manual', headers: { origin: 'https://x.test' }, body: new URLSearchParams({ seq: 1, action: 'save' }) })).headers.get('location'), '/login');
  const login = await fetch(s.base + '/login', { method: 'POST', redirect: 'manual', headers: { origin: 'https://x.test' }, body: new URLSearchParams({ password: 'mat-khau-rat-dai' }) });
  const headers = { cookie: login.headers.get('set-cookie').split(';')[0], origin: 'https://x.test' };
  const good = { seq: 1, action: 'save', back: 'type=in&page=1', type: 'in', amount: '5.000.000', balance: '105.000.000', date: '2024-07-02T11:08:33', content: payload().content, code: '', reference: 'FT1' };
  const post = (o) => fetch(s.base + '/transactions', { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams({ ...good, ...o }) });
  const row = () => s.store.transactionBySeq(1);
  const before = row();

  assert.equal((await post({})).status, 303);
  assert.deepEqual(row(), before, 'lưu mà không đổi gì thì không đánh dấu');
  for (const bad of [{ amount: '1.000,50' }, { amount: '-5' }, { amount: '' }, { balance: 'abc' }, { date: '2024-02-31T10:00' }, { type: 'x' }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(row(), before);
  assert.equal((await post({ seq: 99 })).status, 404);

  const r = await post({ type: 'out', amount: '1.250.000', balance: '', date: '2024-07-03T09:00', content: '<script>x' });
  assert.equal(r.headers.get('location'), '/?type=in&page=1&done=save#t1');
  await post({ type: 'out', amount: '7', balance: '50', content: '<script>x' });
  assert.deepEqual([row().type, row().amount, row().balance, row().raw === before.raw], ['out', 7, 50, true]);
  assert.equal(JSON.parse(row().original).amount, 5000000, 'sửa nhiều lần vẫn giữ bản gốc đầu tiên');
  assert.equal(s.store.summary({}).total_out, 7);
  const page = await (await fetch(s.base + '/', { headers })).text();
  assert.match(page, /Đã sửa/);
  assert.match(page, /Số tiền 5\.000\.000 đ/);
  assert.ok(!page.includes('<script>x'));
  await s.hook(payload());
  assert.equal(row().amount, 7, 'SePay gửi lại không ghi đè bản đã sửa');

  await post({ action: 'restore' });
  assert.deepEqual(row(), before);
});
