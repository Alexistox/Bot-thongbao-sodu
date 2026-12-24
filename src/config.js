export function loadConfig(env = process.env) {
  const config = {
    publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
    host: env.HOST || '127.0.0.1',
    port: Number(env.PORT || 3900),
    dbPath: env.DB_PATH || 'data/sodu.db',
    adminPassword: env.ADMIN_PASSWORD || '',
    botToken: env.TELEGRAM_BOT_TOKEN || '',
    webhookSecret: env.SEPAY_WEBHOOK_SECRET || '',
    apiKey: env.SEPAY_API_KEY || '',
    apiToken: (env.SEPAY_API_TOKEN || '').trim(),
    ledgerUrls: (env.LEDGER_URLS || '').split(',').map((s) => s.trim()).filter(Boolean),
    ledgerSecret: (env.LEDGER_SECRET || '').trim(),
    maxSkew: Number(env.SEPAY_MAX_SKEW || 300),
  };
  const errors = [];
  if (!/^https?:\/\/[^/]+$/.test(config.publicUrl)) errors.push('PUBLIC_URL phải có dạng https://ten-mien (không kèm đường dẫn)');
  if (config.adminPassword.length < 12) errors.push('ADMIN_PASSWORD phải có ít nhất 12 ký tự');
  if (!Number.isInteger(config.port)) errors.push('PORT không hợp lệ');
  if (!(config.maxSkew > 0)) errors.push('SEPAY_MAX_SKEW không hợp lệ');
  if (config.ledgerUrls.some((u) => !/^http:\/\/127\.0\.0\.1:\d+\/\S*$/.test(u))) errors.push('LEDGER_URLS chỉ nhận địa chỉ trong máy, dạng http://127.0.0.1:cổng/notice');
  if (config.ledgerUrls.length && config.ledgerSecret.length < 32) errors.push('LEDGER_SECRET phải có ít nhất 32 ký tự');
  if (errors.length) throw new Error('Cấu hình chưa đúng:\n- ' + errors.join('\n- '));
  return config;
}
