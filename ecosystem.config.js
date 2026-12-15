const path = require("path");

module.exports = {
  apps: [
    {
      name: "whatsapp-marketing-server",
      script: "./backend/src/server.js",
      cwd: __dirname,
      // IMPORTANT: Keep instances at 1 because Baileys WhatsApp Web sessions
      // and cron campaign dispatchers rely on in-process state & sockets.
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
      },
      error_file: "./logs/pm2-error.log",
      out_file: "./logs/pm2-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      merge_logs: true,
      time: true,
    },
  ],
};
