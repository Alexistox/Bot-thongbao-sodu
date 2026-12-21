import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { openStore } from '../src/db.js';
import { createBot } from '../src/telegram.js';
import { createAccountSync } from '../src/sepay-api.js';
import { createApp } from '../src/web.js';
import { loadConfig } from '../src/config.js';
import { PRESETS, renderTemplate, templateError } from '../src/template.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const quiet = { log() {}, error() {} };
const SECRET = 'bi-mat';
const payload = (o = {}) => ({
  id: 92704, gateway: 'Vietcombank', transactionDate: '2024-07-02 11:08:33', accountNumber: '1017588888', subAccount: '', code: null,
  content: 'NGUYEN VAN A <b>chuyển</b> tien', transferType: 'in', description: '', transferAmount: 5000000, accumulated: 105000000, referenceCode: 'FT1', ...o,
});

async function setup(t, over = {}) {
  const sent = [], replies = [], api = { status: 200, list: [] };
  const tg = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (req.url === '/list') {
      res.statusCode = req.headers.authorization === 'Bearer TOK' ? api.status : 401;
      return res.end(JSON.stringify({ bankaccounts: api.list }));
    }
    if (req.url.endsWith('/getChat')) {
      const id = String(JSON.parse(b).chat_id);
      return res.end(JSON.stringify(id.startsWith('-100') ? { ok: true, result: { id: Number(id), type: 'supergroup', title: 'Nhóm ' + id } } : { ok: false, error_code: 400, description: 'chat not found' }));
    }
    if (!req.url.endsWith('/sendMessage')) return res.end('{"ok":true,"result":[]}');
    const r = replies.shift();
    if (!r) sent.push(JSON.parse(b));
    res.end(JSON.stringify(r || { ok: true, result: {} }));
  }).listen(0, '127.0.0.1');
  await once(tg, 'listening');
  const store = openStore(':memory:');
  const bot = createBot({ token: 'T', store, apiBase: `http://127.0.0.1:${tg.address().port}`, log: quiet });
  const config = { publicUrl: 'https://x.test', host: '127.0.0.1', port: 1, adminPassword: 'mat-khau-rat-dai', webhookSecret: SECRET, apiKey: '', maxSkew: 300, ...over };
  const accountSync = createAccountSync({ token: over.apiToken ?? 'TOK', store, url: `http://127.0.0.1:${tg.address().port}/list`, log: quiet });
  const app = createApp({ config, store, bot, accountSync, log: quiet }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${app.address().port}`;
  t.after(async () => { await bot.stop(); app.close(); app.closeAllConnections(); tg.close(); tg.closeAllConnections(); store.close(); });
  const chat = (id, o = {}) => {
    store.registerChat(id, 'Chat ' + id, 'group');
    store.updateChat(id, { approved: true, direction: 'both', accounts: '', keyword: '', min_amount: 0, show_balance: true, ...o });
  };
  const hook = async (body, { ts = Math.floor(Date.now() / 1000), sig, headers } = {}) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    sig ??= 'sha256=' + createHmac('sha256', SECRET).update(`${ts}.${raw}`).digest('hex');
    const r = await fetch(base + '/webhook/sepay', { method: 'POST', body: raw, headers: headers || { 'content-type': 'application/json', 'x-sepay-timestamp': String(ts), 'x-sepay-signature': sig } });
    await bot.drain();
    return { status: r.status, body: await r.json() };
  };
  const form = (path, data, cookie = '', origin = config.publicUrl) => fetch(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(data), headers: { cookie, origin } });
  const login = async () => (await form('/login', { password: config.adminPassword })).headers.get('set-cookie').split(';')[0];
  return { api, accountSync, store, bot, sent, replies, base, chat, hook, form, login };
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
  assert.equal(s.store.chat('1'), undefined);
  s.replies.push({ ok: false, error_code: 429, description: 'chậm lại', parameters: { retry_after: 60 } });
  await s.hook(payload({ id: 4 }));
  assert.equal(s.store.due(Date.now()).length, 1);
});

test('lệnh bot: chat lạ không xem được số dư, chat đã duyệt chỉ thấy phần của mình', async (t) => {
  const s = await setup(t);
  await s.hook(payload()); await s.hook(payload({ id: 2, accountNumber: '222', accumulated: 0 }));
  const say = async (id, text) => { const n = s.sent.length; await s.bot.handleUpdate({ message: { text, chat: { id, type: 'private', first_name: 'A' } } }); return s.sent[n]?.text; };
  assert.equal(await say(7, '/sodu'), undefined);
  assert.equal(s.store.chat(7), undefined);
  assert.match(await say(7, '/start'), /cần duyệt/);
  assert.equal(await say(7, '/gd'), undefined);
  s.chat(7, { accounts: '1017588888' });
  assert.match(await say(7, '/sodu'), /105\.000\.000/);
  assert.doesNotMatch(await say(7, '/sodu'), /222/);
  assert.match(await say(7, '/homnay'), /0 GD/);
  s.chat(7, { show_balance: false });
  assert.doesNotMatch(await say(7, '/sodu'), /105/);
  await s.bot.handleUpdate({ my_chat_member: { chat: { id: 7, type: 'private' }, new_chat_member: { status: 'kicked' } } });
  assert.equal(s.store.chat(7).approved, 0);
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
  s.store.registerChat('5', 'Nhóm', 'group');
  assert.equal((await s.form('/chats', { id: '5', action: 'save', approved: 'on' }, c, 'https://evil.test')).status, 403);
  assert.equal(s.store.chat('5').approved, 0);
  assert.equal((await s.form('/chats', { id: '5', action: 'save', approved: 'on', min_amount: '10.000' }, c)).status, 303);
  assert.equal(s.store.chat('5').min_amount, 10000);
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
});

test('chat: đổi tên, đổi ID, chọn tài khoản, mẫu riêng và gửi thử', async (t) => {
  const s = await setup(t); s.chat('-1001');
  s.store.saveAccount('1017588888', 'NGUYEN VAN A', 'VCB');
  const c = await s.login();
  const save = (o) => s.form('/chats', { id: '-1001', new_id: '-1001', action: 'save', approved: 'on', scope: 'all', mode: 'default', ...o }, c);
  // Chọn "một số tài khoản" mà không chọn gì thì không được thành "tất cả".
  assert.equal((await save({ scope: 'some' })).status, 400);
  assert.equal((await save({ mode: 'custom', template: '<b>x' })).status, 400);
  assert.equal((await save({ new_id: '-55' })).status, 400);
  assert.equal(s.store.chat('-1001').name, '');
  const tested = await save({ action: 'test', new_id: '-1002', mode: 'custom', template: 'MAU {{account_name}}' });
  assert.equal(tested.status, 200);
  assert.match(await tested.text(), /Kết nối được với/);
  assert.equal(s.sent.at(-1).chat_id, '-1002');
  assert.match(s.sent.at(-1).text, /MAU NGUYEN VAN A/);
  assert.equal(s.store.chat('-1001').template, '');
  s.store.enqueue('-1001', 'cũ');
  assert.equal((await save({ new_id: '-1002', name: 'Kế toán', scope: 'some', account: '1017588888', mode: 'custom', template: '{{account_name}} {{amount}}' })).status, 303);
  assert.equal(s.store.chat('-1001'), undefined);
  assert.equal(s.store.chat('-1002').name, 'Kế toán');
  s.sent.length = 0;
  await s.hook(payload()); await s.hook(payload({ id: 2, accountNumber: '999' }));
  assert.deepEqual(s.sent.map((m) => [m.chat_id, m.text]), [['-1002', 'NGUYEN VAN A 5.000.000']]);
  s.store.registerChat('-1002', 'Tên Telegram mới', 'supergroup');
  assert.equal(s.store.chat('-1002').name, 'Kế toán');
  s.chat('-1003');
  assert.equal((await s.form('/chats', { id: '-1003', new_id: '-1002', action: 'save' }, c)).status, 400);
  assert.equal((await s.form('/chats', { new_id: '-1004', action: 'add' }, c)).status, 303);
  assert.equal(s.store.chat('-1004').approved, 0);
  assert.equal((await s.form('/chats', { new_id: '44', action: 'add' }, c)).status, 400);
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
    INSERT INTO chats (id,title,kind,approved,created_at) VALUES ('1','A','private',1,1); INSERT INTO sessions VALUES ('t', 9999999999999);`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const s = openStore(path);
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
  await s.accountSync.sync();
  assert.equal(s.store.accountName('1017588888'), 'Shop');
  s.api.status = 500; await s.accountSync.sync();
  assert.match(s.accountSync.state.error, /HTTP 500/);
  assert.equal(s.store.accountDirectory()[0].linked, 1);
});

test('thiếu hoặc sai API Token', async (t) => {
  const s = await setup(t, { apiToken: '' }); const c = await s.login();
  assert.match(await (await fetch(s.base + '/accounts', { headers: { cookie: c } })).text(), /SEPAY_API_TOKEN/);
  const bad = await setup(t, { apiToken: 'SAI' });
  await bad.accountSync.sync();
  assert.match(bad.accountSync.state.error, /từ chối API Token/);
});
