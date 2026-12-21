const path = require('node:path');

module.exports = {
  apps: [{
    name: 'bot-thongbao-sodu',
    cwd: path.join(__dirname, '..'),
    script: 'src/main.js',
    // Chỉ chạy một tiến trình: Telegram không cho hai tiến trình cùng nhận tin của một bot.
    exec_mode: 'fork',
    instances: 1,
    kill_timeout: 20000,
    max_memory_restart: '300M',
  }],
};
