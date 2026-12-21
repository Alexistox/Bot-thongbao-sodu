import { accountList } from './db.js';
import { esc, money, signed, viDate, vnTime } from './format.js';
import { MAX_TEMPLATE, PRESETS, VARIABLES } from './template.js';

export const css = `
:root{color-scheme:light dark;--bg:light-dark(#f5f6f4,#141816);--card:light-dark(#fff,#1c211f);--text:light-dark(#1b211e,#e6ebe8);--mute:light-dark(#5d6862,#9aa69f);--line:light-dark(#dde2de,#313835);--accent:light-dark(#0b6b4f,#5cc9a2);--on-accent:light-dark(#fff,#10201a);--in:light-dark(#0b6b4f,#5cc9a2);--out:light-dark(#b3372b,#f0897e)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
header{background:var(--card);border-bottom:1px solid var(--line);padding:0 20px;display:flex;flex-wrap:wrap;gap:4px 20px;align-items:center}
header b{margin-right:8px}header a{color:var(--mute);text-decoration:none;padding:14px 0;border-bottom:2px solid transparent}
header a[aria-current]{color:var(--text);border-color:var(--accent)}header form{margin-left:auto}
main{max-width:1160px;margin:0 auto;padding:24px 20px 60px}
h1{font-size:1.4rem;margin:0 0 16px}h2{font-size:1.05rem;margin:28px 0 10px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin-bottom:14px}
.accounts{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;margin-bottom:22px}.accounts .card{margin:0}
.big{font-size:1.4rem;font-weight:650;font-variant-numeric:tabular-nums}
.mute{color:var(--mute);font-size:.875rem}.in{color:var(--in)}.out{color:var(--out)}
.filters,.fields{display:flex;flex-wrap:wrap;gap:12px;align-items:end}.fields{margin:12px 0}
label{font-size:.875rem;color:var(--mute);display:grid;gap:4px}label.check{display:flex;align-items:center;gap:7px;color:var(--text);min-height:40px}
input,select,button{font:inherit;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:7px 10px;min-height:40px;max-width:100%}
input[type=checkbox]{min-height:0;width:18px;height:18px;accent-color:var(--accent)}
button{cursor:pointer;background:var(--card)}button.main{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:600}button.plain{border:0;background:none;color:var(--mute)}
button:hover{filter:brightness(.95)}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.scroll{overflow-x:auto;padding:0}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}th{font-size:.8125rem;color:var(--mute);font-weight:600;white-space:nowrap}.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.nowrap{white-space:nowrap}
.content{min-width:240px;overflow-wrap:anywhere}a{color:var(--accent)}code{overflow-wrap:anywhere}
.row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin:14px 0}
.note{border:1px solid var(--accent);border-radius:6px;padding:10px 14px;margin-bottom:16px}.note.bad{border-color:var(--out)}
.login{max-width:360px;margin:14vh auto 0}.login form{display:grid;gap:14px}
dl{display:grid;grid-template-columns:minmax(120px,auto) 1fr;gap:8px 20px;margin:0}dt{color:var(--mute)}dd{margin:0;overflow-wrap:anywhere}
.facts{margin:12px 0}
.login label.check{min-height:0}
fieldset{border:0;border-top:1px solid var(--line);margin:16px 0 0;padding:14px 0 0;min-width:0}legend{float:left;width:100%;font-weight:600;margin-bottom:10px}legend+*{clear:both}
.pick{position:relative}.pick summary{list-style:none;cursor:pointer;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:7px 34px 7px 10px;min-height:40px;width:min(360px,100%);font-size:1rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pick summary::-webkit-details-marker{display:none}.pick summary::after{content:"▾";float:right;margin-right:-22px;color:var(--mute)}
.pick .list{border:1px solid var(--line);border-radius:6px;background:var(--bg);margin-top:4px;max-height:280px;overflow-y:auto;width:min(460px,100%);padding:4px 12px}
.list label.check{padding:7px 0;align-items:flex-start;border-top:1px solid var(--line)}.list label.check:first-child,.list .first{border-top:0}
input[type=radio]{min-height:0;width:18px;height:18px;accent-color:var(--accent)}.check input{flex:none;margin:2px 0 0;padding:0}
.editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;margin-top:10px}.editor>*{min-width:0}
textarea{font:.9rem/1.5 ui-monospace,monospace;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:10px;width:100%;min-height:230px;resize:vertical}
.tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.tools button,.tools select{min-height:36px;padding:4px 11px}
.bubble{background:var(--bg);border:1px solid var(--line);border-radius:6px 14px 14px 14px;padding:12px 14px;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px}.bubble code{color:var(--accent)}
form:not(:has([name=mode][value=custom]:checked)) .custom{display:none}form:not(:has([name=mode][value=custom]:checked)) .editor{grid-template-columns:minmax(0,1fr)}
[name=name]{width:240px}[hidden]{display:none}
@media(max-width:760px){.editor{grid-template-columns:minmax(0,1fr)}}
`;

const page = (title, body, current) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Báo số dư</title><link rel="stylesheet" href="/style.css?v=3"><link rel="icon" href="data:,"></head><body>
${current ? `<header><b>Báo số dư</b>${[['/', 'Giao dịch'], ['/chats', 'Chat nhận tin'], ['/accounts', 'Tài khoản ngân hàng'], ['/status', 'Kết nối']]
    .map(([h, t]) => `<a href="${h}"${h === current ? ' aria-current="page"' : ''}>${t}</a>`).join('')}<form method="post" action="/logout"><button class="plain">Đăng xuất</button></form></header>` : ''}
<main>${body}</main>${current === '/chats' ? '<script src="/app.js?v=2"></script>' : ''}</body></html>`;

const option = (v, text, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(text)}</option>`;
const time = (ms) => esc(viDate(vnTime(ms)));

export const login = (error) => page('Đăng nhập', `<div class="card login"><h1>Báo số dư</h1>${error ? `<p class="note bad" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/login"><input name="username" value="admin" autocomplete="username" hidden><label>Mật khẩu<input type="password" name="password" required autofocus autocomplete="current-password"></label><label class="check"><input type="checkbox" name="remember" checked>Luôn giữ đăng nhập trên máy này</label><button class="main">Đăng nhập</button></form></div>`);

export const error = (message) => page('Lỗi', `<div class="card"><h1>Không thực hiện được</h1><p>${esc(message)}</p><a href="/">Về trang giao dịch</a></div>`);

export function transactions({ filter, summary, page: n, pages, accounts, rows }) {
  const link = (extra) => esc('?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), ...extra }));
  const cards = accounts.map((a) => `<div class="card"><div class="mute">${esc(a.gateway)} · ${esc(a.account)}</div>${a.name ? `<div>${esc(a.name)}</div>` : ''}
    ${a.known ? `<div class="big">${money(a.known.balance)}</div><div class="mute">Lúc ${esc(viDate(a.known.date))}</div>` : a.linked ? `<div class="big">${money(a.linked.balance)}</div><div class="mute">Theo SePay lúc ${time(a.linked.synced_at)}</div>` : '<div>Chưa có số dư</div><div class="mute">Ngân hàng không gửi số dư kèm giao dịch</div>'}</div>`).join('');
  const names = new Map(accounts.map((a) => [a.account, a.name]));
  const body = rows.map((t) => `<tr><td class="nowrap">${esc(viDate(t.date))}</td><td class="nowrap">${esc(t.gateway)}<div class="mute">${esc(t.account)}${names.get(t.account) ? `<br>${esc(names.get(t.account))}` : ''}${t.sub_account ? `<br>TK ảo ${esc(t.sub_account)}` : ''}</div></td>
    <td class="num ${t.type}"><b>${signed(t)}</b></td><td class="num">${t.balance ? money(t.balance) : '<span class="mute">Không có</span>'}</td>
    <td class="content">${esc(t.content || t.description)}<div class="mute">${esc([t.code, t.reference].filter(Boolean).join(' · '))}</div></td></tr>`).join('');
  const filtered = Object.values(filter).some(Boolean);
  return page('Giao dịch', `<h1>Giao dịch</h1>${cards ? `<div class="accounts">${cards}</div>` : ''}
<form class="filters" method="get"><label>Tìm nội dung, mã<input type="search" name="q" value="${esc(filter.q)}"></label>
<label>Tài khoản<select name="account">${option('', 'Tất cả', filter.account)}${accounts.map((a) => option(a.account, `${a.gateway} ${a.account} ${a.name}`.trim(), filter.account)).join('')}</select></label>
<label>Loại<select name="type">${option('', 'Tất cả', filter.type)}${option('in', 'Tiền vào', filter.type)}${option('out', 'Tiền ra', filter.type)}</select></label>
<label>Từ ngày<input type="date" name="from" value="${esc(filter.from)}"></label><label>Đến ngày<input type="date" name="to" value="${esc(filter.to)}"></label>
<button class="main">Lọc</button>${filtered ? '<a href="/">Bỏ lọc</a>' : ''}</form>
<div class="row"><span>${summary.count} giao dịch · Vào <b class="in">+${money(summary.total_in)}</b> · Ra <b class="out">-${money(summary.total_out)}</b></span>${rows.length ? `<a href="/export.csv${link({})}">Tải CSV</a>` : ''}</div>
<div class="card scroll">${rows.length ? `<table><thead><tr><th>Thời gian</th><th>Tài khoản</th><th class="num">Số tiền</th><th class="num">Số dư sau GD</th><th>Nội dung</th></tr></thead><tbody>${body}</tbody></table>`
    : `<table><tr><td>${filtered ? 'Không có giao dịch khớp bộ lọc.' : 'Chưa có giao dịch. Xem trang <a href="/status">Kết nối</a> để gắn webhook SePay.'}</td></tr></table>`}</div>
${pages > 1 ? `<nav class="row" aria-label="Phân trang"><span>${n > 1 ? `<a href="${link({ page: n - 1 })}">Trang trước</a>` : ''}</span><span class="mute">Trang ${n}/${pages}</span><span>${n < pages ? `<a href="${link({ page: n + 1 })}">Trang sau</a>` : ''}</span></nav>` : ''}`, '/');
}

const kindName = (kind) => (kind === 'private' ? 'Cá nhân' : kind === 'channel' ? 'Kênh' : 'Nhóm');

function accountPicker(c, accounts) {
  const chosen = accountList(c.accounts), some = c.some ?? chosen.length > 0;
  const known = new Set(accounts.map((a) => a.number));
  const all = [...accounts, ...chosen.filter((n) => !known.has(n)).map((number) => ({ number, name: '', bank: '' }))];
  const picked = all.filter((a) => chosen.includes(a.number));
  return `<details class="pick"><summary>${esc(some ? picked.map((a) => a.name || a.number).join(', ') || 'Chưa chọn tài khoản' : 'Tất cả tài khoản')}</summary><div class="list">
<label class="check first"><input type="radio" name="scope" value="all"${some ? '' : ' checked'}>Tất cả tài khoản</label>
<label class="check"><input type="radio" name="scope" value="some"${some ? ' checked' : ''}>Chỉ các tài khoản được chọn</label>
${all.map((a) => `<label class="check"><input type="checkbox" name="account" value="${esc(a.number)}" data-label="${esc(a.name || a.number)}"${some && chosen.includes(a.number) ? ' checked' : ''}>
<span><b>${esc(a.number)}</b>${a.virtual ? ' (TK ảo)' : ''}<br><span class="mute">${esc([a.name || 'Chưa đặt tên', a.bank].filter(Boolean).join(' · '))}</span></span></label>`).join('')}
</div></details><div class="mute">Đặt tên hoặc thêm tài khoản ở trang <a href="/accounts">Tài khoản ngân hàng</a>.</div>`;
}

function chatCard(c, { accounts, preview, notice }) {
  const custom = c.custom ?? !!c.template;
  return `<form class="card chat" method="post" action="/chats"><input type="hidden" name="id" value="${esc(c.id)}">
${notice ? `<p class="note${notice.bad ? ' bad' : ''}" role="${notice.bad ? 'alert' : 'status'}">${esc(notice.text)}</p>` : ''}
<b>${esc(c.name || c.title)}</b> <span class="mute">${kindName(c.kind)}${c.name ? ` · trên Telegram: ${esc(c.title)}` : ''}</span>
${c.approved ? '' : '<div class="out">Chưa nhận thông báo</div>'}${c.failed ? `<div class="out">${c.failed} tin gửi lỗi, xem trang <a href="/status">Kết nối</a></div>` : ''}
<div class="fields"><label>Tên hiển thị<input name="name" value="${esc(c.name || c.title)}" maxlength="100"></label>
<label>ID chat<input name="new_id" value="${esc(c.new_id ?? c.id)}" required></label><button name="action" value="test">Kiểm tra và gửi tin mẫu</button></div>
<div class="fields"><label class="check"><input type="checkbox" name="approved"${c.approved ? ' checked' : ''}>Cho phép nhận thông báo</label>
<label class="check"><input type="checkbox" name="show_balance"${c.show_balance ? ' checked' : ''}>Hiện số dư</label></div>
<fieldset><legend>Tài khoản được báo</legend>${accountPicker(c, accounts)}</fieldset>
<fieldset><legend>Điều kiện</legend><div class="fields"><label>Loại giao dịch<select name="direction">${option('both', 'Cả vào và ra', c.direction)}${option('in', 'Chỉ tiền vào', c.direction)}${option('out', 'Chỉ tiền ra', c.direction)}</select></label>
<label>Số tiền từ (đ)<input name="min_amount" inputmode="numeric" value="${esc(c.min_amount)}"></label>
<label>Nội dung có chứa<input name="keyword" value="${esc(c.keyword)}" placeholder="Trống là tất cả"></label></div></fieldset>
<fieldset><legend>Mẫu tin nhắn</legend><div class="fields"><label class="check"><input type="radio" name="mode" value="default"${custom ? '' : ' checked'}>Mặc định</label>
<label class="check"><input type="radio" name="mode" value="custom"${custom ? ' checked' : ''}>Tùy chỉnh</label></div>
<div class="editor"><div class="custom"><div class="tools">${PRESETS.map(([n, t]) => `<button type="button" data-preset="${esc(t)}">${n}</button>`).join('')}
<button type="button" data-wrap="b" aria-label="In đậm"><b>B</b></button><button type="button" data-wrap="i" aria-label="In nghiêng"><i>I</i></button><button type="button" data-wrap="code" aria-label="Chữ dạng mã">&lt;&gt;</button>
<select data-insert aria-label="Chèn biến"><option value="">Chèn biến</option>${Object.entries(VARIABLES).map(([k, [d]]) => `<option value="{{${k}}}">${esc(d)}</option>`).join('')}</select></div>
<textarea name="template" maxlength="${MAX_TEMPLATE}" aria-label="Nội dung mẫu tin" spellcheck="false">
${esc(custom ? c.template : PRESETS[0][1])}</textarea><div class="mute">Dòng nào chỉ có biến không có dữ liệu sẽ tự ẩn, ví dụ số dư khi bạn tắt Hiện số dư.</div></div>
<div><div class="mute">Xem trước</div><div class="bubble" aria-live="polite">${preview(c)}</div><div class="out" data-error hidden></div></div></div></fieldset>
<div class="fields"><button class="main" name="action" value="save">Lưu</button><button class="plain" name="action" value="delete" formnovalidate data-confirm="Xóa chat này và mọi cài đặt của nó?">Xóa chat</button></div></form>`;
}

export function chats({ chats: list, accounts, bot, done, draft, notice, adding, preview }) {
  const messages = { save: 'Đã lưu cài đặt.', delete: 'Đã xóa chat.', add: 'Đã thêm chat. Chọn tài khoản, bật "Cho phép nhận thông báo" rồi bấm Lưu.' };
  const handle = bot.username ? `<a href="https://t.me/${esc(bot.username)}">@${esc(bot.username)}</a>` : 'bot';
  const top = notice && !notice.chat ? notice : Object.hasOwn(messages, done || '') ? { text: messages[done] } : null;
  return page('Chat nhận tin', `<h1>Chat nhận tin</h1>${top ? `<p class="note${top.bad ? ' bad' : ''}" role="${top.bad ? 'alert' : 'status'}">${esc(top.text)}</p>` : ''}
<p>Nhắn <code>/start</code> cho ${handle}, hoặc thêm bot vào nhóm hay kênh. Chat sẽ hiện ở đây để bạn duyệt.</p>
${list.map((c) => chatCard(draft?.id === c.id ? { ...draft, failed: c.failed } : c, { accounts, preview, notice: notice?.chat === c.id ? notice : null })).join('') || '<div class="card">Chưa có chat nào.</div>'}
<h2>Thêm chat bằng ID</h2><form class="card" method="post" action="/chats"><div class="fields"><label>ID chat<input name="new_id" required placeholder="-100xxxxxxxxxx" value="${esc(adding?.id)}"></label>
<label>Tên hiển thị<input name="name" maxlength="100" placeholder="Trống là tên trên Telegram" value="${esc(adding?.name)}"></label><button class="main" name="action" value="add">Kiểm tra và thêm</button></div>
<div class="mute">Bot phải có sẵn trong nhóm. Gõ <code>/id</code> trong nhóm để xem ID.</div></form>`, '/chats');
}

function accountCard(a) {
  return `<form class="card" method="post" action="/accounts"><input type="hidden" name="number" value="${esc(a.number)}">
<b>${esc(a.name || 'Chưa có tên')}</b> <span class="mute">${esc([a.number, a.bank_full || a.bank, a.virtual ? 'Tài khoản ảo' : ''].filter(Boolean).join(' · '))}</span>
${a.linked ? `<dl class="facts"><dt>Trạng thái</dt><dd class="${a.active ? 'in' : 'out'}">${a.active ? 'Đang hoạt động' : 'Tạm khóa'}</dd>
<dt>Chủ tài khoản</dt><dd>${esc(a.holder || 'SePay không có tên')}</dd>${a.label ? `<dt>Tên gợi nhớ</dt><dd>${esc(a.label)}</dd>` : ''}
<dt>Số dư trên SePay</dt><dd>${a.balance ? money(a.balance) : 'Không có'}</dd><dt>Giao dịch gần nhất</dt><dd>${a.last_transaction ? esc(viDate(a.last_transaction)) : 'Chưa có'}</dd></dl>` : ''}
<div class="fields"><label>Tên tự đặt<input name="name" maxlength="100" value="${esc(a.custom_name)}" placeholder="${esc(a.holder || 'Ví dụ: Nguyen Van A')}"></label>
${a.linked ? '' : `<label>Ngân hàng<input name="bank" maxlength="50" value="${esc(a.bank)}"></label>`}<button name="action" value="save">Lưu</button>${a.used || a.linked ? '' : '<button class="plain" name="action" value="delete">Xóa</button>'}</div></form>`;
}

export function accounts({ accounts: list, sync, done }) {
  const messages = { save: 'Đã lưu tài khoản.', delete: 'Đã xóa thông tin tài khoản.', sync: 'Đã cập nhật từ SePay.' };
  const linked = list.filter((a) => a.linked), others = list.filter((a) => !a.linked);
  return page('Tài khoản ngân hàng', `<h1>Tài khoản ngân hàng</h1>${Object.hasOwn(messages, done || '') ? `<p class="note" role="status">${messages[done]}</p>` : ''}
${sync.error ? `<p class="note bad" role="alert">${esc(sync.error)}</p>` : ''}
<h2>Đang liên kết với SePay</h2>
${sync.enabled ? `<form class="row" method="post" action="/accounts"><span class="mute">${sync.at ? `Cập nhật lúc ${time(sync.at)}, tự làm mới mỗi 30 phút` : 'Chưa cập nhật được'}</span><button name="action" value="sync">Cập nhật từ SePay</button></form>${linked.map(accountCard).join('') || '<div class="card">SePay chưa trả về tài khoản nào.</div>'}`
    : `<div class="card">Để lấy tên chủ tài khoản từ SePay, cần một API Token. Webhook không gửi kèm tên.<ol><li>Trên my.sepay.vn, vào Cấu hình Công ty, API Access, bấm Thêm API.</li><li>Dán token vào dòng <code>SEPAY_API_TOKEN=</code> trong file <code>.env</code> trên VPS.</li><li>Khởi động lại bot.</li></ol></div>${linked.map(accountCard).join('')}`}
${others.length ? `<h2>${sync.at ? 'Không có trong danh sách SePay' : 'Từ giao dịch và tự thêm'}</h2>${others.map(accountCard).join('')}` : ''}
<h2>Thêm tài khoản thủ công</h2><form class="card" method="post" action="/accounts"><div class="fields"><label>Số tài khoản<input name="number" required maxlength="40"></label><label>Tên tài khoản<input name="name" maxlength="100"></label><label>Ngân hàng<input name="bank" maxlength="50"></label><button class="main" name="action" value="save">Thêm</button></div></form>`, '/accounts');
}

export function status({ config, webhook, bot, problems }) {
  return page('Kết nối', `<h1>Kết nối</h1><div class="card"><dl>
<dt>URL webhook</dt><dd><code>${esc(config.publicUrl)}/webhook/sepay</code></dd>
<dt>Kiểu xác thực</dt><dd>${config.webhookSecret ? 'HMAC-SHA256' : 'API Key'}</dd>
<dt>Webhook gần nhất</dt><dd>${webhook.lastOk ? `${time(webhook.lastOk.at)}, ${webhook.lastOk.id ? `giao dịch ${webhook.lastOk.id}` : 'gửi thử'}` : 'Chưa nhận từ khi khởi động'}</dd>
${webhook.lastError ? `<dt>Bị từ chối gần nhất</dt><dd class="out">${time(webhook.lastError.at)}: ${esc(webhook.lastError.reason)}</dd>` : ''}
<dt>Bot Telegram</dt><dd>${bot.error ? `<span class="out">${esc(bot.error)}</span>` : bot.username ? `@${esc(bot.username)} đang hoạt động` : 'Đang kết nối'}</dd></dl></div>
<h2>Cách gắn webhook trên SePay</h2><div class="card">Trên my.sepay.vn, tạo webhook với URL ở trên, kiểu dữ liệu <code>application/json</code>, xác thực <b>${config.webhookSecret ? 'HMAC-SHA256' : 'API Key'}</b>, và bật tự động gửi lại khi máy chủ trả lỗi. Sau đó bấm Gửi thử.</div>
<h2>Tin chưa gửi được</h2>${problems.length ? `<div class="card scroll"><table><thead><tr><th>Thời gian</th><th>Chat</th><th>Trạng thái</th><th>Lỗi</th></tr></thead><tbody>${problems.map((p) => `<tr><td class="nowrap">${time(p.created_at)}</td><td>${esc(p.title)}</td><td class="nowrap">${p.status === 'failed' ? 'Đã dừng' : `Sẽ thử lại (${p.attempts})`}</td><td>${esc(p.error)}</td></tr>`).join('')}</tbody></table></div>
<form method="post" action="/retry"><button>Gửi lại các tin đã dừng</button></form>` : '<div class="card">Không có.</div>'}`, '/status');
}
