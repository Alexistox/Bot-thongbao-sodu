import { esc, money, signed, viDate, vnTime } from './format.js';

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
`;

const page = (title, body, current) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Báo số dư</title><link rel="stylesheet" href="/style.css"><link rel="icon" href="data:,"></head><body>
${current ? `<header><b>Báo số dư</b>${[['/', 'Giao dịch'], ['/chats', 'Chat nhận tin'], ['/status', 'Kết nối']]
    .map(([h, t]) => `<a href="${h}"${h === current ? ' aria-current="page"' : ''}>${t}</a>`).join('')}<form method="post" action="/logout"><button class="plain">Đăng xuất</button></form></header>` : ''}
<main>${body}</main></body></html>`;

const option = (v, text, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(text)}</option>`;
const time = (ms) => esc(viDate(vnTime(ms)));

export const login = (error) => page('Đăng nhập', `<div class="card login"><h1>Báo số dư</h1>${error ? `<p class="note bad" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/login"><label>Mật khẩu<input type="password" name="password" required autofocus autocomplete="current-password"></label><button class="main">Đăng nhập</button></form></div>`);

export const error = (message) => page('Lỗi', `<div class="card"><h1>Không thực hiện được</h1><p>${esc(message)}</p><a href="/">Về trang giao dịch</a></div>`);

export function transactions({ filter, summary, page: n, pages, accounts, rows }) {
  const link = (extra) => esc('?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), ...extra }));
  const cards = accounts.map((a) => `<div class="card"><div class="mute">${esc(a.gateway)} · ${esc(a.account)}</div>
    ${a.known ? `<div class="big">${money(a.known.balance)}</div><div class="mute">Lúc ${esc(viDate(a.known.date))}</div>` : '<div>Chưa có số dư</div><div class="mute">Ngân hàng không gửi số dư kèm giao dịch</div>'}</div>`).join('');
  const body = rows.map((t) => `<tr><td class="nowrap">${esc(viDate(t.date))}</td><td class="nowrap">${esc(t.gateway)}<div class="mute">${esc(t.account)}${t.sub_account ? `<br>TK ảo ${esc(t.sub_account)}` : ''}</div></td>
    <td class="num ${t.type}"><b>${signed(t)}</b></td><td class="num">${t.balance ? money(t.balance) : '<span class="mute">Không có</span>'}</td>
    <td class="content">${esc(t.content || t.description)}<div class="mute">${esc([t.code, t.reference].filter(Boolean).join(' · '))}</div></td></tr>`).join('');
  const filtered = Object.values(filter).some(Boolean);
  return page('Giao dịch', `<h1>Giao dịch</h1>${cards ? `<div class="accounts">${cards}</div>` : ''}
<form class="filters" method="get"><label>Tìm nội dung, mã<input type="search" name="q" value="${esc(filter.q)}"></label>
<label>Tài khoản<select name="account">${option('', 'Tất cả', filter.account)}${accounts.map((a) => option(a.account, `${a.gateway} ${a.account}`, filter.account)).join('')}</select></label>
<label>Loại<select name="type">${option('', 'Tất cả', filter.type)}${option('in', 'Tiền vào', filter.type)}${option('out', 'Tiền ra', filter.type)}</select></label>
<label>Từ ngày<input type="date" name="from" value="${esc(filter.from)}"></label><label>Đến ngày<input type="date" name="to" value="${esc(filter.to)}"></label>
<button class="main">Lọc</button>${filtered ? '<a href="/">Bỏ lọc</a>' : ''}</form>
<div class="row"><span>${summary.count} giao dịch · Vào <b class="in">+${money(summary.total_in)}</b> · Ra <b class="out">-${money(summary.total_out)}</b></span>${rows.length ? `<a href="/export.csv${link({})}">Tải CSV</a>` : ''}</div>
<div class="card scroll">${rows.length ? `<table><thead><tr><th>Thời gian</th><th>Tài khoản</th><th class="num">Số tiền</th><th class="num">Số dư sau GD</th><th>Nội dung</th></tr></thead><tbody>${body}</tbody></table>`
    : `<table><tr><td>${filtered ? 'Không có giao dịch khớp bộ lọc.' : 'Chưa có giao dịch. Xem trang <a href="/status">Kết nối</a> để gắn webhook SePay.'}</td></tr></table>`}</div>
${pages > 1 ? `<nav class="row" aria-label="Phân trang"><span>${n > 1 ? `<a href="${link({ page: n - 1 })}">Trang trước</a>` : ''}</span><span class="mute">Trang ${n}/${pages}</span><span>${n < pages ? `<a href="${link({ page: n + 1 })}">Trang sau</a>` : ''}</span></nav>` : ''}`, '/');
}

export function chats({ chats: list, bot, done }) {
  const messages = { save: 'Đã lưu cài đặt.', delete: 'Đã xóa chat.', test: 'Đã đưa tin thử vào hàng gửi.' };
  const handle = bot.username ? `<a href="https://t.me/${esc(bot.username)}">@${esc(bot.username)}</a>` : 'bot';
  return page('Chat nhận tin', `<h1>Chat nhận tin</h1>${messages[done] ? `<p class="note" role="status">${messages[done]}</p>` : ''}
<p>Nhắn <code>/start</code> cho ${handle}, hoặc thêm bot vào nhóm hay kênh. Chat sẽ hiện ở đây để bạn duyệt.</p>
${list.map((c) => `<form class="card" method="post" action="/chats"><input type="hidden" name="id" value="${esc(c.id)}">
<b>${esc(c.title)}</b> <span class="mute">${c.kind === 'private' ? 'Cá nhân' : c.kind === 'channel' ? 'Kênh' : 'Nhóm'} · ${esc(c.id)}</span>
${c.approved ? '' : '<div class="out">Chưa nhận thông báo</div>'}${c.failed ? `<div class="out">${c.failed} tin gửi lỗi, xem trang <a href="/status">Kết nối</a></div>` : ''}
<div class="fields"><label class="check"><input type="checkbox" name="approved"${c.approved ? ' checked' : ''}>Cho phép nhận thông báo</label>
<label class="check"><input type="checkbox" name="show_balance"${c.show_balance ? ' checked' : ''}>Hiện số dư</label></div>
<div class="fields"><label>Loại giao dịch<select name="direction">${option('both', 'Cả vào và ra', c.direction)}${option('in', 'Chỉ tiền vào', c.direction)}${option('out', 'Chỉ tiền ra', c.direction)}</select></label>
<label>Số tiền từ (đ)<input name="min_amount" inputmode="numeric" value="${c.min_amount}"></label>
<label>Chỉ các tài khoản<input name="accounts" value="${esc(c.accounts)}" placeholder="Trống là tất cả"></label>
<label>Nội dung có chứa<input name="keyword" value="${esc(c.keyword)}" placeholder="Trống là tất cả"></label></div>
<div class="fields"><button class="main" name="action" value="save">Lưu</button>${c.approved ? '<button name="action" value="test">Gửi tin thử</button>' : ''}<button class="plain" name="action" value="delete">Xóa chat</button></div></form>`).join('')
    || '<div class="card">Chưa có chat nào.</div>'}`, '/chats');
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
