export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const money = (n) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' đ';
export const signed = (tx) => (tx.type === 'in' ? '+' : '-') + money(tx.amount);

/** Ngày giờ Việt Nam (UTC+7) dạng "YYYY-MM-DD HH:mm:ss", cùng định dạng SePay gửi. */
export const vnTime = (ms = Date.now()) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
export const viDate = (s) => {
  const [d, t = ''] = String(s).split(' ');
  return `${d.split('-').reverse().join('/')} ${t}`.trim();
};

const cut = (s, max) => (s.length > max ? s.slice(0, max) + '…' : s);

export function txMessage(tx, { showBalance = true, test = false, accountName = '' } = {}) {
  const lines = [];
  if (test) lines.push('🧪 <b>Giao dịch thử từ SePay</b>');
  lines.push(`${tx.type === 'in' ? '🟢 Tiền vào' : '🔴 Tiền ra'}: <b>${signed(tx)}</b>`);
  lines.push(`🏦 ${esc(tx.gateway)} · <code>${esc(tx.account)}</code>${accountName ? ` · ${esc(accountName)}` : ''}`);
  if (tx.sub_account) lines.push(`👤 Tài khoản ảo: <code>${esc(tx.sub_account)}</code>`);
  lines.push(`🕒 ${esc(viDate(tx.date))}`);
  lines.push(`📝 ${esc(cut(tx.content || tx.description || '(không có nội dung)', 1000))}`);
  if (tx.code) lines.push(`🔖 Mã thanh toán: <code>${esc(tx.code)}</code>`);
  if (tx.reference) lines.push(`#️⃣ Mã GD: <code>${esc(tx.reference)}</code>`);
  // SePay gửi accumulated = 0 khi ngân hàng không cung cấp số dư.
  if (showBalance && tx.balance) lines.push(`💰 Số dư: <b>${money(tx.balance)}</b>`);
  return lines.join('\n');
}
