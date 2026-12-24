import { accountList, EDITABLE } from './db.js';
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
.fold{padding:0}.fold>summary{list-style:none;cursor:pointer;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-radius:8px}.fold>summary::-webkit-details-marker{display:none}
.fold>summary::after{content:"▾";color:var(--mute)}.fold[open]>summary::after{content:"▴"}.fold>summary>span{display:flex;flex-wrap:wrap;gap:2px 14px;align-items:baseline;min-width:0;overflow-wrap:anywhere}
.fold[open]>summary{border-bottom:1px solid var(--line);border-radius:8px 8px 0 0}.fold>form,.help{padding:14px 16px}
[name=name]{width:240px}[name=url]{width:min(440px,100vw - 76px)}.help dl{display:block}.help dd{margin-bottom:10px}pre{overflow-x:auto;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:10px 12px;font-size:.875rem}
.edit{margin-top:6px}.edit summary{cursor:pointer;color:var(--accent);font-size:.875rem;width:fit-content}.edit textarea{min-height:76px;font:inherit}.edit .fields>label{flex:1 1 150px}.edit .wide{flex-basis:100%!important}.edit input,.edit select{width:100%;min-width:0}
[hidden]{display:none}
@media(max-width:760px){.editor{grid-template-columns:minmax(0,1fr)}}
`;

const page = (title, body, current) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Báo số dư</title><link rel="stylesheet" href="/style.css?v=6"><link rel="icon" href="data:,"></head><body>
${current ? `<header><b>Báo số dư</b>${[['/', 'Giao dịch'], ['/chats', 'Chat nhận tin'], ['/accounts', 'Tài khoản ngân hàng'], ['/bots', 'Bot Telegram'], ['/sepay', 'Tài khoản SePay'], ['/api', 'API và webhook'], ['/status', 'Kết nối']]
    .map(([h, t]) => `<a href="${h}"${h === current ? ' aria-current="page"' : ''}>${t}</a>`).join('')}<form method="post" action="/logout"><button class="plain">Đăng xuất</button></form></header>` : ''}
<main>${body}</main>${['/chats', '/bots', '/sepay', '/api'].includes(current) ? '<script src="/app.js?v=5"></script>' : ''}</body></html>`;

const option = (v, text, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(text)}</option>`;
const time = (ms) => esc(viDate(vnTime(ms)));

export const login = (error) => page('Đăng nhập', `<div class="card login"><h1>Báo số dư</h1>${error ? `<p class="note bad" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/login"><input name="username" value="admin" autocomplete="username" hidden><label>Mật khẩu<input type="password" name="password" required autofocus autocomplete="current-password"></label><label class="check"><input type="checkbox" name="remember" checked>Luôn giữ đăng nhập trên máy này</label><button class="main">Đăng nhập</button></form></div>`);

export const error = (message) => page('Lỗi', `<div class="card"><h1>Không thực hiện được</h1><p>${esc(message)}</p><a href="/">Về trang giao dịch</a></div>`);

const fieldName = { type: 'Loại', amount: 'Số tiền', balance: 'Số dư', date: 'Thời gian', content: 'Nội dung', code: 'Mã thanh toán', reference: 'Mã tham chiếu' };
const fieldText = (k, v) => (k === 'type' ? (v === 'in' ? 'Tiền vào' : 'Tiền ra') : k === 'amount' ? money(v) : k === 'balance' ? (v ? money(v) : 'không có') : k === 'date' ? viDate(v) : v || 'trống');

function editBox(t, draft, back) {
  const original = t.original && JSON.parse(t.original), x = draft || t;
  const amount = (v) => esc(typeof v === 'number' ? money(v).slice(0, -2) : v);
  return `${original ? `<div class="mute"><b>Đã sửa</b> ${time(t.edited_at)}. Gốc: ${esc(EDITABLE.filter((k) => original[k] !== t[k]).map((k) => `${fieldName[k]} ${fieldText(k, original[k])}`).join('; '))}</div>` : ''}
<details class="edit"${draft ? ' open' : ''}><summary>Sửa</summary>${draft ? `<p class="note bad" role="alert">${esc(draft.problem)}</p>` : ''}
<form method="post" action="/transactions"><input type="hidden" name="seq" value="${t.seq}"><input type="hidden" name="back" value="${esc(back)}"><div class="fields">
<label>Loại<select name="type">${option('in', 'Tiền vào', x.type)}${option('out', 'Tiền ra', x.type)}</select></label>
<label>Số tiền<input name="amount" inputmode="numeric" required value="${amount(x.amount)}"></label>
<label>Số dư sau GD<input name="balance" value="${x.balance ? amount(x.balance) : ''}" placeholder="Không có"></label>
<label>Thời gian<input type="datetime-local" step="1" name="date" required value="${esc(x.date.replace(' ', 'T'))}"></label>
<label>Mã thanh toán<input name="code" value="${esc(x.code)}"></label><label>Mã tham chiếu<input name="reference" value="${esc(x.reference)}"></label>
<label class="wide">Nội dung<textarea name="content">\n${esc(x.content)}</textarea></label>
<button class="main" name="action" value="save">Lưu</button>${original ? '<button name="action" value="restore" formnovalidate>Khôi phục số gốc</button>' : ''}</div></form></details>`;
}

export function transactions({ filter, summary, page: n, pages, accounts, rows, done, draft }) {
  const back = String(new URLSearchParams({ ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), ...(n > 1 ? { page: n } : {}) }));
  const notice = { save: 'Đã lưu giao dịch. Tin Telegram và webhook đã gửi trước đó không thay đổi.', restore: 'Đã khôi phục số liệu gốc từ SePay.' }[done];
  // Giao dịch đang sửa dở có thể không còn trong trang này nếu dữ liệu vừa thay đổi.
  const lost = draft && !rows.some((t) => t.seq === draft.seq);
  const link = (extra) => esc('?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), ...extra }));
  const cards = accounts.map((a) => `<div class="card"><div class="mute">${esc(a.gateway)} · ${esc(a.account)}</div>${a.name ? `<div>${esc(a.name)}</div>` : ''}
    ${a.known ? `<div class="big">${money(a.known.balance)}</div><div class="mute">Lúc ${esc(viDate(a.known.date))}</div>` : a.linked ? `<div class="big">${money(a.linked.balance)}</div><div class="mute">Theo SePay lúc ${time(a.linked.synced_at)}</div>` : '<div>Chưa có số dư</div><div class="mute">Ngân hàng không gửi số dư kèm giao dịch</div>'}</div>`).join('');
  const names = new Map(accounts.map((a) => [a.account, a.name]));
  const body = rows.map((t) => `<tr id="t${t.seq}"><td class="nowrap">${esc(viDate(t.date))}</td><td class="nowrap">${esc(t.gateway)}<div class="mute">${esc(t.account)}${names.get(t.account) ? `<br>${esc(names.get(t.account))}` : ''}${t.sub_account ? `<br>TK ảo ${esc(t.sub_account)}` : ''}</div></td>
    <td class="num ${t.type}"><b>${signed(t)}</b></td><td class="num">${t.balance ? money(t.balance) : '<span class="mute">Không có</span>'}</td>
    <td class="content">${esc(t.content || t.description)}<div class="mute">${esc([t.code, t.reference].filter(Boolean).join(' · '))}</div>${editBox(t, draft?.seq === t.seq ? draft : null, back)}</td></tr>`).join('');
  const filtered = Object.values(filter).some(Boolean);
  return page('Giao dịch', `<h1>Giao dịch</h1>${notice ? `<p class="note" role="status">${notice}</p>` : ''}${lost ? `<p class="note bad" role="alert">${esc(draft.problem)}</p>` : ''}${cards ? `<div class="accounts">${cards}</div>` : ''}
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

const botName = (b) => (b.username ? `@${b.username}` : `Bot ${b.hint}`);
const botPicker = (bots, current) => `<label>Bot gửi tin<select name="bot_id">${bots.map((b) => option(String(b.id), botName(b), String(current ?? bots[0].id))).join('')}</select></label>`;

function chatCard(c, saved, { accounts, bots, preview, notice }) {
  const custom = c.custom ?? !!c.template;
  const bot = bots.find((b) => b.id === saved.bot_id);
  // Dòng thu gọn hiện dữ liệu đã lưu; phần sửa bên trong có thể đang giữ thay đổi chưa lưu.
  return `<details class="card fold"${notice ? ' open' : ''}><summary><span><b>${esc(saved.name || saved.title)}</b>
<span class="mute"><code>${esc(saved.chat_id)}</code>${bot ? ` · ${esc(botName(bot))}` : ''}</span>
${saved.approved ? '' : '<span class="out">Chưa nhận thông báo</span>'}${saved.failed ? `<span class="out">${saved.failed} tin gửi lỗi</span>` : ''}</span></summary>
<form class="chat" method="post" action="/chats"><input type="hidden" name="id" value="${esc(c.id)}">
${notice ? `<p class="note${notice.bad ? ' bad' : ''}" role="${notice.bad ? 'alert' : 'status'}">${esc(notice.text)}</p>` : ''}
<div class="mute">${kindName(c.kind)}${c.name ? ` · trên Telegram: ${esc(c.title)}` : ''}</div>${saved.failed ? `<div>${saved.failed} tin gửi lỗi, xem trang <a href="/status">Kết nối</a></div>` : ''}
<div class="fields"><label>Tên hiển thị<input name="name" value="${esc(c.name || c.title)}" maxlength="100"></label>
<label>ID chat<input name="new_id" value="${esc(c.new_id ?? c.chat_id)}" required></label>${botPicker(bots, c.bot_id)}<button name="action" value="test">Gửi tin mẫu và lưu</button></div>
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
<div class="fields"><button class="main" name="action" value="save">Lưu</button><button class="plain" name="action" value="delete" formnovalidate data-confirm="Xóa chat này và mọi cài đặt của nó?">Xóa chat</button></div></form></details>`;
}

export function chats({ chats: list, accounts, bots, done, draft, notice, adding, preview }) {
  const messages = { save: 'Đã lưu cài đặt.', delete: 'Đã xóa chat.', add: 'Đã thêm chat. Bấm vào chat để chọn tài khoản, bật "Cho phép nhận thông báo" rồi bấm Lưu.' };
  const handle = bots.filter((b) => b.username).map((b) => `<a href="https://t.me/${esc(b.username)}">@${esc(b.username)}</a>`).join(', ') || 'bot';
  const top = notice && !notice.chat ? notice : Object.hasOwn(messages, done || '') ? { text: messages[done] } : null;
  return page('Chat nhận tin', `<h1>Chat nhận tin</h1>${top ? `<p class="note${top.bad ? ' bad' : ''}" role="${top.bad ? 'alert' : 'status'}">${esc(top.text)}</p>` : ''}
<p>Nhắn <code>/start</code> cho ${handle}, hoặc thêm bot vào nhóm hay kênh. Chat sẽ hiện ở đây để bạn duyệt. Bấm vào một chat để sửa.</p>
${list.map((c) => chatCard(draft?.id === c.id ? draft : c, c, { accounts, bots, preview, notice: notice?.chat === c.id ? notice : null })).join('') || '<div class="card">Chưa có chat nào.</div>'}
<h2>Thêm chat bằng ID</h2>${bots.length ? `<form class="card" method="post" action="/chats"><div class="fields"><label>ID chat<input name="new_id" required placeholder="-100xxxxxxxxxx" value="${esc(adding?.id)}"></label>
<label>Tên hiển thị<input name="name" maxlength="100" placeholder="Trống là tên trên Telegram" value="${esc(adding?.name)}"></label>${botPicker(bots, adding?.bot_id)}<button class="main" name="action" value="add">Kiểm tra và thêm</button></div>
<div class="mute">Bot phải có sẵn trong nhóm. Gõ <code>/id</code> trong nhóm để xem ID.</div></form>` : '<div class="card">Chưa có bot. Thêm bot ở trang <a href="/bots">Bot Telegram</a> trước.</div>'}`, '/chats');
}

function accountCard(a) {
  return `<form class="card" method="post" action="/accounts"><input type="hidden" name="number" value="${esc(a.number)}">
<b>${esc(a.name || 'Chưa có tên')}</b> <span class="mute">${esc([a.number, a.bank_full || a.bank, a.virtual ? 'Tài khoản ảo' : '', a.linked ? a.source : ''].filter(Boolean).join(' · '))}</span>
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
    : `<div class="card">Để lấy tên chủ tài khoản từ SePay, cần một API Token. Thêm token ở trang <a href="/sepay">Tài khoản SePay</a>.</div>${linked.map(accountCard).join('')}`}
${others.length ? `<h2>${sync.at ? 'Không có trong danh sách SePay' : 'Từ giao dịch và tự thêm'}</h2>${others.map(accountCard).join('')}` : ''}
<h2>Thêm tài khoản thủ công</h2><form class="card" method="post" action="/accounts"><div class="fields"><label>Số tài khoản<input name="number" required maxlength="40"></label><label>Tên tài khoản<input name="name" maxlength="100"></label><label>Ngân hàng<input name="bank" maxlength="50"></label><button class="main" name="action" value="save">Thêm</button></div></form>`, '/accounts');
}

const botStatus = (b) => (b.error ? `<span class="out">${esc(b.error)}</span>` : b.connected ? '<span class="in">Đang hoạt động</span>' : 'Đang kết nối');

export function bots({ bots: list, done, error: problem }) {
  const messages = { add: 'Đã thêm bot.', replace: 'Đã đổi token.', delete: 'Đã xóa bot.' };
  const tokenField = '<label>Token từ @BotFather<input type="password" name="token" required autocomplete="off" placeholder="123456789:AAE..."></label>';
  return page('Bot Telegram', `<h1>Bot Telegram</h1>${problem ? `<p class="note bad" role="alert">${esc(problem)}</p>` : Object.hasOwn(messages, done || '') ? `<p class="note" role="status">${messages[done]}</p>` : ''}
<p>Mỗi bot cần một token riêng từ <a href="https://t.me/BotFather">@BotFather</a>. Không dùng token của bot đang chạy ở chương trình khác, vì cả hai sẽ mất tin.</p>
${list.map((b) => `<div class="card"><b>${b.username ? `<a href="https://t.me/${esc(b.username)}">@${esc(b.username)}</a>` : 'Chưa rõ tên'}</b> <span class="mute">${esc(b.hint)} · ${b.chats} chat</span><div>${botStatus(b)}</div>
<form class="fields" method="post" action="/bots" autocomplete="off"><input type="hidden" name="id" value="${b.id}">${tokenField}<button name="action" value="replace">Đổi token</button>
<button class="plain" name="action" value="delete" formnovalidate data-confirm="Xóa bot này cùng ${b.chats} chat và cài đặt của chúng?">Xóa bot</button></form></div>`).join('') || '<div class="card">Chưa có bot nào.</div>'}
<h2>Thêm bot</h2><form class="card" method="post" action="/bots" autocomplete="off"><div class="fields">${tokenField}<button class="main" name="action" value="add">Kiểm tra và thêm</button></div></form>
<p class="mute">Đổi sang token của bot khác thì các chat được giữ lại, nhưng bạn phải thêm bot mới vào nhóm, còn chat cá nhân phải nhắn /start cho bot mới.</p>`, '/bots');
}

const authName = { hmac: 'HMAC-SHA256', apikey: 'API Key' };
// SePay không có API liên kết ngân hàng hay đổi gói cho tài khoản my.sepay.vn, nên chỉ mở đúng trang.
const sepayLinks = [['bankaccount/connect', 'Liên kết ngân hàng mới'], ['company/plans', 'Gói dịch vụ'], ['invoices', 'Hóa đơn và thanh toán']]
  .map(([path, text]) => `<a href="https://my.sepay.vn/${path}" target="_blank" rel="noopener noreferrer">${text}</a>`).join(' · ');
const webhookFacts = (w) => `<dt>Webhook gần nhất</dt><dd>${w.lastOk ? `${time(w.lastOk.at)}, ${w.lastOk.id ? `giao dịch ${w.lastOk.id}` : 'gửi thử'}` : 'Chưa nhận từ khi khởi động'}</dd>
${w.lastError ? `<dt>Bị từ chối gần nhất</dt><dd class="out">${time(w.lastError.at)}: ${esc(w.lastError.reason)}</dd>` : ''}`;

export function sepay({ sources: list, publicUrl, done, error: problem }) {
  const messages = { add: 'Đã thêm tài khoản SePay. Chép URL webhook bên dưới sang SePay.', save: 'Đã lưu.', delete: 'Đã xóa tài khoản SePay.' };
  const fields = (x) => `<div class="fields"><label>Tên gợi nhớ<input name="name" required maxlength="60" value="${esc(x?.name)}" placeholder="Ví dụ: SePay công ty B"></label>
<label>Kiểu xác thực<select name="auth">${option('hmac', authName.hmac, x?.auth)}${option('apikey', authName.apikey, x?.auth)}</select></label>
<label>${x?.auth ? 'Khóa mới' : 'Khóa xác thực'}<input type="password" name="secret" autocomplete="off" placeholder="${x?.auth ? 'Trống là giữ nguyên' : 'Có thể điền sau'}"></label>
<label>API Token<input type="password" name="api_token" autocomplete="off" placeholder="${x?.has_token ? 'Trống là giữ nguyên' : 'Không bắt buộc'}"></label></div>`;
  return page('Tài khoản SePay', `<h1>Tài khoản SePay</h1>${problem ? `<p class="note bad" role="alert">${esc(problem)}</p>` : Object.hasOwn(messages, done || '') ? `<p class="note" role="status">${messages[done]}</p>` : ''}
<p>Mỗi tài khoản SePay có một URL webhook riêng. Chat đang để "Tất cả tài khoản" sẽ nhận tin từ mọi tài khoản SePay ở đây.</p>
<p class="mute">Các liên kết "Trên SePay" mở theo tài khoản SePay đang đăng nhập trong trình duyệt. Hãy đăng nhập đúng tài khoản trước khi thao tác.</p>
${list.map((x) => `<form class="card" method="post" action="/sepay" autocomplete="off"><input type="hidden" name="id" value="${x.id}"><b>${esc(x.name)}</b>
<dl class="facts"><dt>URL webhook</dt><dd><code>${esc(publicUrl)}/webhook/sepay${x.path ? `/${esc(x.path)}` : ''}</code></dd>
<dt>Xác thực</dt><dd${x.auth ? '' : ' class="out"'}>${authName[x.auth] || 'Chưa có khóa, mọi webhook đang bị từ chối'}</dd>${webhookFacts(x.webhook)}
<dt>API Token</dt><dd>${!x.has_token ? 'Chưa có, nên không lấy được tên chủ tài khoản' : x.sync.error ? `<span class="out">${esc(x.sync.error)}</span>` : x.sync.at ? `Đang dùng, cập nhật lúc ${time(x.sync.at)}` : 'Đang kết nối'}</dd>
<dt>Trên SePay</dt><dd>${sepayLinks}</dd></dl>
${fields(x)}${x.has_token ? '<label class="check"><input type="checkbox" name="drop_token">Bỏ API Token đang dùng</label>' : ''}
<div class="fields"><button class="main" name="action" value="save">Lưu</button><button class="plain" name="action" value="delete" formnovalidate data-confirm="Xóa tài khoản SePay này? URL webhook của nó sẽ ngừng nhận, giao dịch cũ vẫn giữ lại.">Xóa</button></div></form>`).join('') || '<div class="card">Chưa có tài khoản SePay nào.</div>'}
<h2>Thêm tài khoản SePay</h2><form class="card" method="post" action="/sepay" autocomplete="off">${fields()}<button class="main" name="action" value="add">Thêm</button></form>
<h2>Cách gắn webhook</h2><div class="card"><ol><li>Thêm tài khoản ở trên để có URL webhook.</li><li>Trên my.sepay.vn, đăng nhập đúng tài khoản SePay đó, tạo webhook với URL vừa có, kiểu dữ liệu <code>application/json</code>, xác thực HMAC-SHA256 hoặc API Key, và bật tự động gửi lại.</li>
<li>Chép khóa của webhook về ô Khóa xác thực ở đây, bấm Lưu.</li><li>Bấm Gửi thử trên SePay rồi tải lại trang này để xem kết quả.</li></ol>
<p>API Token dùng để lấy tên chủ tài khoản, tạo ở Cấu hình Công ty, API Access.</p></div>`, '/sepay');
}

export function status({ sources: list, bots: botList, problems }) {
  return page('Kết nối', `<h1>Kết nối</h1>${list.map((x) => `<div class="card"><b>${esc(x.name)}</b><dl class="facts">${webhookFacts(x.webhook)}</dl></div>`).join('') || '<div class="card">Chưa có tài khoản SePay. Thêm ở trang <a href="/sepay">Tài khoản SePay</a>.</div>'}
<h2>Bot Telegram</h2><div class="card">${botList.map((b) => `<div>${esc(botName(b))}: ${botStatus(b)}</div>`).join('') || 'Chưa có bot'}</div>
<h2>Tin chưa gửi được</h2>${problems.length ? `<div class="card scroll"><table><thead><tr><th>Thời gian</th><th>Chat</th><th>Trạng thái</th><th>Lỗi</th></tr></thead><tbody>${problems.map((p) => `<tr><td class="nowrap">${time(p.created_at)}</td><td>${esc(p.title)}</td><td class="nowrap">${p.status === 'failed' ? 'Đã dừng' : `Sẽ thử lại (${p.attempts})`}</td><td>${esc(p.error)}</td></tr>`).join('')}</tbody></table></div>
<form method="post" action="/retry"><button>Gửi lại các tin đã dừng</button></form>` : '<div class="card">Không có.</div>'}`, '/status');
}

const outAuth = { hmac: 'HMAC-SHA256', apikey: 'API Key', none: 'Không xác thực' };
const directionName = { both: 'Cả vào và ra', in: 'Chỉ tiền vào', out: 'Chỉ tiền ra' };
const noteOf = (n) => (n ? `<p class="note${n.bad ? ' bad' : ''}" role="${n.bad ? 'alert' : 'status'}">${esc(n.text)}</p>` : '');

/** Phần quyền dùng chung cho khóa API và webhook. */
const accessFields = (x, accounts) => `<fieldset><legend>Tài khoản được xem</legend>${accountPicker(x, accounts)}</fieldset>
<fieldset><legend>Quyền</legend><div class="fields"><label>Loại giao dịch<select name="direction">${Object.entries(directionName).map(([v, n]) => option(v, n, x.direction)).join('')}</select></label>
<label class="check"><input type="checkbox" name="show_balance"${x.show_balance ? ' checked' : ''}>Cho xem số dư</label></div></fieldset>`;

const accessSummary = (x, accounts) => {
  const names = accountList(x.accounts).map((n) => accounts.find((a) => a.number === n)?.name || n);
  return [names.length ? names.join(', ') : 'Tất cả tài khoản', directionName[x.direction], x.show_balance ? '' : 'Ẩn số dư'].filter(Boolean).join(' · ');
};

const foldCard = (title, mute, warn, notice, body) => `<details class="card fold"${notice ? ' open' : ''}><summary><span><b>${esc(title)}</b><span class="mute">${mute}</span>${warn ? `<span class="out">${warn}</span>` : ''}</span></summary>${body}</details>`;

export function api({ tokens, webhooks, accounts, deliveries, stopped, publicUrl, done, notice, draft, created }) {
  const messages = { save: 'Đã lưu.', delete: 'Đã xóa.', hook: 'Đã thêm webhook. Bấm vào webhook để gửi thử.', retry: 'Đang gửi lại.' };
  const blank = { some: true, accounts: '', direction: 'both', show_balance: 1, auth: 'hmac', name: '', url: '' };
  const pick = (key, saved) => (draft?.key === key ? { ...saved, ...draft } : saved);
  const noticeFor = (key) => (notice?.key === key ? notice : null);
  const nameField = (x, hint) => `<label>Tên gợi nhớ<input name="name" required maxlength="60" value="${esc(x.name)}" placeholder="${hint}"></label>`;
  const buttons = (question, extra = '') => `<div class="fields"><button class="main" name="action" value="save">Lưu</button>${extra}<button class="plain" name="action" value="delete" formnovalidate data-confirm="${question}">Xóa</button></div>`;
  const hookFields = (x, isNew) => `<div class="fields">${nameField(x, 'Ví dụ: Website bán hàng')}<label>Địa chỉ nhận<input name="url" type="url" required maxlength="500" value="${esc(x.url)}" placeholder="https://ten-mien.com/webhook"></label></div>
<div class="fields"><label>Kiểu xác thực<select name="auth">${Object.entries(outAuth).map(([v, n]) => option(v, n, x.auth)).join('')}</select></label>
<label>Khóa<input type="password" name="secret" maxlength="200" autocomplete="off" placeholder="${isNew ? 'Trống là tự tạo' : 'Trống là giữ nguyên'}"></label>${isNew ? '' : `<label class="check"><input type="checkbox" name="active"${x.active ? ' checked' : ''}>Đang bật</label>`}</div>
${accessFields(x, accounts)}`;
  const tokenCard = (saved) => {
    const key = `token-${saved.id}`, n = noticeFor(key), x = pick(key, saved);
    return foldCard(saved.name, `<code>${esc(saved.hint)}</code> · ${esc(accessSummary(saved, accounts))}`, '', n, `<form method="post" action="/api/tokens"><input type="hidden" name="id" value="${saved.id}">${noteOf(n)}
<div class="mute">Tạo lúc ${time(saved.created_at)} · ${saved.last_used_at ? `Dùng gần nhất ${time(saved.last_used_at)}` : 'Chưa dùng lần nào'}</div>
<div class="fields">${nameField(x, '')}</div>${accessFields(x, accounts)}${buttons('Xóa API Token này? Chương trình đang dùng nó sẽ mất quyền ngay.')}</form>`);
  };
  const hookCard = (saved) => {
    const key = `hook-${saved.id}`, n = noticeFor(key), x = pick(key, saved);
    const plain = /^http:/.test(saved.url) && !/^http:\/\/(localhost|127\.)/.test(saved.url);
    return foldCard(saved.name, `${esc(saved.url)} · ${esc(accessSummary(saved, accounts))}`, saved.active ? '' : 'Đang tắt', n, `<form method="post" action="/api/webhooks" autocomplete="off"><input type="hidden" name="id" value="${saved.id}">${noteOf(n)}
${plain ? '<div class="out">Địa chỉ http:// không mã hóa, người khác trên đường truyền có thể đọc được giao dịch. Nên dùng https://.</div>' : ''}
${hookFields(x, false)}${buttons('Xóa webhook này? Các giao dịch đang chờ gửi tới đây cũng bị bỏ.', '<button name="action" value="test">Lưu và gửi thử</button>')}</form>`);
  };
  const state = (d) => ({ done: '<span class="in">Đã nhận</span>', failed: '<span class="out">Đã dừng</span>', skipped: 'Bỏ qua', pending: d.attempts ? `Sẽ gửi lại lúc ${time(d.next_at)}` : 'Đang gửi' })[d.status];
  const newToken = pick('token-new', blank), newHook = pick('hook-new', blank);
  return page('API và webhook', `<h1>API và webhook</h1>${Object.hasOwn(messages, done || '') ? noteOf({ text: messages[done] }) : ''}
${created ? `<div class="note" role="status"><b>${esc(created.label)}</b><div class="fields"><code id="created">${esc(created.value)}</code><button type="button" data-copy="created">Chép</button></div>Chép và cất ngay. Khóa này chỉ hiện một lần.</div>` : ''}
<p>Cho phần mềm khác lấy giao dịch từ website này, theo đúng định dạng của SePay. Mỗi API Token và mỗi webhook chỉ thấy những tài khoản bạn chọn.</p>
<h2>API Token</h2>${tokens.map(tokenCard).join('') || '<div class="card">Chưa có API Token nào.</div>'}
<details class="card fold"${noticeFor('token-new') ? ' open' : ''}><summary><b>Tạo API Token</b></summary><form method="post" action="/api/tokens">${noteOf(noticeFor('token-new'))}
<div class="fields">${nameField(newToken, 'Ví dụ: Phần mềm kế toán')}</div>${accessFields(newToken, accounts)}<div class="fields"><button class="main" name="action" value="add">Tạo</button></div></form></details>
<h2>Webhook gửi đi</h2>${webhooks.map(hookCard).join('') || '<div class="card">Chưa có webhook nào.</div>'}
<details class="card fold"${noticeFor('hook-new') ? ' open' : ''}><summary><b>Thêm webhook</b></summary><form method="post" action="/api/webhooks" autocomplete="off">${noteOf(noticeFor('hook-new'))}
${hookFields(newHook, true)}<div class="fields"><button class="main" name="action" value="add">Thêm</button></div></form></details>
<h2>Nhật ký gửi webhook</h2>${deliveries.length ? `<div class="card scroll"><table><thead><tr><th>Thời gian</th><th>Webhook</th><th>Tài khoản</th><th class="num">Số tiền</th><th>Trạng thái</th></tr></thead><tbody>${deliveries.map((d) => `<tr><td class="nowrap">${time(d.created_at)}</td><td>${esc(d.hook)}</td><td>${esc(d.account)}</td><td class="num ${d.type}">${signed(d)}</td><td>${state(d)}${d.error ? `<div class="mute">${esc(d.error)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card">Chưa gửi giao dịch nào.</div>'}
${stopped ? `<form method="post" action="/api/retry"><button>Gửi lại ${stopped} giao dịch đã dừng</button></form>` : ''}
<h2>Cách dùng</h2><details class="card fold"><summary><b>Gọi API</b></summary><div class="help"><p>Giống API của SePay, chỉ đổi <code>https://my.sepay.vn</code> thành <code>${esc(publicUrl)}</code>:</p>
<pre>curl "${esc(publicUrl)}/userapi/transactions/list?limit=20" \\
  -H "Authorization: Bearer API_TOKEN"</pre>
<dl>
<dt><code>/userapi/transactions/list</code></dt><dd>Danh sách giao dịch, mới nhất trước. Lọc bằng <code>account_number</code>, <code>transaction_date_min</code>, <code>transaction_date_max</code>, <code>since_id</code>, <code>reference_number</code>, <code>amount_in</code>, <code>amount_out</code>, <code>limit</code> (tối đa 5000)</dd>
<dt><code>/userapi/transactions/details/{id}</code></dt><dd>Một giao dịch</dd><dt><code>/userapi/transactions/count</code></dt><dd>Đếm giao dịch, dùng cùng bộ lọc</dd>
<dt><code>/userapi/bankaccounts/list</code></dt><dd>Tài khoản được cấp quyền. Lọc bằng <code>short_name</code>, <code>last_transaction_date_min</code>, <code>last_transaction_date_max</code>, <code>limit</code></dd>
<dt><code>/userapi/bankaccounts/details/{số tài khoản}</code></dt><dd>Một tài khoản</dd><dt><code>/userapi/bankaccounts/count</code></dt><dd>Đếm tài khoản</dd></dl>
<p>Mỗi token gọi tối đa 5 lần mỗi giây. <code>id</code> giao dịch là số thứ tự trên website này, khác mã của SePay. Số dư là 0 khi ngân hàng không gửi số dư hoặc token không được xem số dư.</p></div></details>
<details class="card fold"><summary><b>Nhận webhook</b></summary><div class="help"><p>Mỗi giao dịch mới được gửi bằng <code>POST</code>, nội dung JSON:</p>
<pre>{"id": 278, "gateway": "ACB", "transactionDate": "2026-12-24 13:36:23", "accountNumber": "0123456789",
 "subAccount": "", "code": null, "content": "NGUYEN VAN A chuyen tien", "transferType": "in",
 "description": "", "transferAmount": 3000, "accumulated": 0, "referenceCode": "FT123"}</pre>
<ul><li>HMAC-SHA256: <code>X-SePay-Signature</code> là <code>sha256=</code> cộng HMAC của <code>{X-SePay-Timestamp}.{nội dung}</code>, giống SePay.</li><li>API Key: header <code>Authorization: Apikey KHÓA</code>.</li>
<li>Bên nhận trả mã 2xx là xong. Lỗi thì website gửi lại 12 lần trong khoảng 16 giờ. Một giao dịch có thể tới hai lần, hãy bỏ qua <code>id</code> đã xử lý.</li><li>Gửi thử dùng <code>id</code> 0. Không ghi sổ giao dịch này.</li></ul></div></details>`, '/api');
}
