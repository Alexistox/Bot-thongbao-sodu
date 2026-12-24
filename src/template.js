import { esc, money, viDate } from './format.js';

export const MAX_TEMPLATE = 2000;
const cut = (s, max) => (s.length > max ? s.slice(0, max) + '…' : s);
const number = (n) => money(n).slice(0, -2);

/** Biến dùng được trong mẫu tin. Tên trùng với SePay ở những biến SePay có công bố. */
export const VARIABLES = {
  vao_hay_ra: ['"vào" hoặc "ra"', (t) => (t.type === 'in' ? 'vào' : 'ra')],
  thu_hay_chi: ['"收入" hoặc "支出" (tiếng Trung)', (t) => (t.type === 'in' ? '收入' : '支出')],
  cong_hay_tru: ['Dấu + hoặc -', (t) => (t.type === 'in' ? '+' : '-')],
  amount: ['Số tiền', (t) => number(t.amount)],
  amount_in: ['Tiền vào (0 nếu là tiền ra)', (t) => number(t.type === 'in' ? t.amount : 0)],
  amount_out: ['Tiền ra (0 nếu là tiền vào)', (t) => number(t.type === 'out' ? t.amount : 0)],
  accumulated: ['Số dư', (t, o) => (o.showBalance && t.balance ? number(t.balance) : '')],
  account_number: ['Số tài khoản', (t) => t.account],
  account_name: ['Tên tài khoản', (t, o) => o.accountName || ''],
  bank_name: ['Ngân hàng', (t) => t.gateway],
  sub_account: ['Tài khoản ảo', (t) => t.sub_account],
  transaction_date: ['Thời gian', (t) => viDate(t.date)],
  transaction_content: ['Nội dung chuyển khoản', (t) => cut(t.content || t.description, 1000)],
  code: ['Mã thanh toán', (t) => t.code],
  reference_number: ['Mã tham chiếu', (t) => t.reference],
  id: ['ID giao dịch SePay', (t) => String(t.id)],
};

export const PRESETS = [
  ['Mẫu 1', `Có giao dịch mới!
- Tiền {{vao_hay_ra}}: <code>{{cong_hay_tru}}{{amount}} đ</code>
- Tài khoản: <code>{{account_number}}</code> tại <code>{{bank_name}}</code>
- Tên: <b>{{account_name}}</b>
- Lúc: <code>{{transaction_date}}</code>
- Số dư: <code>{{accumulated}} đ</code>
- Mã tham chiếu: <code>{{reference_number}}</code>
- Nội dung CK: <code>{{transaction_content}}</code>`],
  ['Mẫu 2', `--------- ID: {{id}} ---------
✳️ Tiền vào: <code>{{amount_in}} đ</code>
➖ Tiền ra: <code>{{amount_out}} đ</code>
⛳ Số dư: <code>{{accumulated}} đ</code>
🏦 Tài khoản: <code>{{account_number}}</code> {{bank_name}}
👤 Tên: {{account_name}}
ℹ️ Nội dung: <code>{{transaction_content}}</code>
#️⃣ Mã thanh toán: <code>{{code}}</code>
⚓ Mã tham chiếu: <code>{{reference_number}}</code>
⏰ Lúc: <code>{{transaction_date}}</code>`],
  ['Mẫu 3', `<b>{{cong_hay_tru}}{{amount}} đ</b> · {{bank_name}} {{account_name}}
{{transaction_content}}
Số dư: {{accumulated}} đ`],
  ['中文 (Tiếng Trung)', `有新交易!
- {{thu_hay_chi}}: <code>{{cong_hay_tru}}{{amount}} VND</code>
- 账号: <code>{{account_number}}</code> ({{bank_name}})
- 户名: <b>{{account_name}}</b>
- 时间: <code>{{transaction_date}}</code>
- 余额: <code>{{accumulated}} VND</code>
- 参考号: <code>{{reference_number}}</code>
- 转账内容: <code>{{transaction_content}}</code>`],
  ['Việt + 中文', `Có giao dịch mới! / 有新交易!
- Tiền {{vao_hay_ra}} / {{thu_hay_chi}}: <code>{{cong_hay_tru}}{{amount}} đ</code>
- Tài khoản / 账号: <code>{{account_number}}</code> ({{bank_name}})
- Tên / 户名: <b>{{account_name}}</b>
- Lúc / 时间: <code>{{transaction_date}}</code>
- Số dư / 余额: <code>{{accumulated}} đ</code>
- Mã tham chiếu / 参考号: <code>{{reference_number}}</code>
- Nội dung CK / 转账内容: <code>{{transaction_content}}</code>`],
];

/** Nhãn của tin thử, theo ngôn ngữ của mẫu: Trung, song ngữ hoặc Việt. */
export function testLabel(template) {
  if (!/\p{Script=Han}/u.test(template)) return 'Tin thử';
  // Không tính riêng chữ "đ" vì mẫu tiếng Trung vẫn có thể ghi đơn vị tiền là đ.
  return /[ăơư\u1ea0-\u1ef9]/i.test(template) ? 'Tin thử / 测试消息' : '测试消息';
}

const TOKEN = /<(\/?)(b|strong|i|em|u|s|code|pre)>|<a href="(https?:\/\/[^"<>\s]+)">|<(\/)(a)>/gi;
const VAR = /\{\{\s*(\w+)\s*\}\}/g;

/** Trả về lý do mẫu không dùng được, hoặc null. */
export function templateError(template) {
  if (!template.trim()) return 'Nội dung mẫu tin đang trống.';
  if (template.length > MAX_TEMPLATE) return `Mẫu tin dài quá ${MAX_TEMPLATE} ký tự.`;
  for (const [, name] of template.matchAll(VAR)) if (!Object.hasOwn(VARIABLES, name)) return `Không có biến {{${name}}}.`;
  return tagError(template);
}

function tagError(text) {
  const open = [];
  for (const m of text.matchAll(TOKEN)) {
    const tag = (m[2] || m[5] || 'a').toLowerCase();
    if (!(m[1] || m[4])) open.push(tag);
    else if (open.pop() !== tag) return `Thẻ </${tag}> đặt sai chỗ hoặc thiếu thẻ mở.`;
  }
  return open.length ? `Thẻ <${open.at(-1)}> chưa được đóng.` : null;
}

/** Giữ các thẻ Telegram cho phép, mọi ký tự HTML khác thành chữ thường. */
function sanitize(text) {
  const plain = (s) => s.replace(/&(?!(?:lt|gt|amp|quot);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = '', last = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += plain(text.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + plain(text.slice(last));
}

/** Trả về null nếu kết quả rỗng hoặc quá dài để gửi, khi đó nơi gọi dùng mẫu mặc định. */
export function renderTemplate(template, tx, options) {
  if (templateError(template)) return null;
  const value = (name) => VARIABLES[name][1](tx, options) || '';
  const text = template.replace(/\r\n?/g, '\n').split('\n').filter((line) => {
    // Ẩn dòng mà mọi biến đều không có dữ liệu, trừ khi dòng đó mở hoặc đóng thẻ của dòng khác.
    const names = [...line.matchAll(VAR)].map((m) => m[1]);
    return !names.length || names.some(value) || tagError(line);
  }).map((line) => sanitize(line).replace(VAR, (_, name) => esc(value(name)))).join('\n').trim();
  const visible = text.replace(/<[^>]*>/g, '').trim();
  return visible && visible.length <= 4000 ? text : null;
}
